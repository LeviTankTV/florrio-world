#pragma once

#include "world/world_instance.hpp"

#include <filesystem>
#include <functional>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace florr::app {

enum class TransferPhase {
  requested,
  reserved,
  detached,
  active,
  completed,
  rejected,
  rolled_back
};
struct TransferOperation {
  std::string key, source, destination, destination_point, reason;
  core::AccountId account;
  core::LifeId source_life, destination_life;
  TransferPhase phase{TransferPhase::requested};
  bool replayed{};
  core::Vec2 source_position;
  std::optional<core::Vec2> source_portal;
  bool source_spin_completed{};
  // Map id of the instance that received the life. Mound rooms use a synthetic
  // "mound:<key>|<map>" destination while the instance reports ant_hole1..5, so
  // confirmation must compare this resolved id.
  std::string destination_map;
  [[nodiscard]] bool committed() const {
    return phase == TransferPhase::active || phase == TransferPhase::completed;
  }
};
[[nodiscard]] const char* transfer_phase_name(TransferPhase phase);

// One process owns every loaded instance. Routes select resources; account
// ownership is independent of physical sockets and survives socket replacement.
class WorldRouter {
 public:
  explicit WorldRouter(world::WorldInstance& primary,
                       std::shared_ptr<const world::WorldCatalog> catalog = nullptr);
  void load_maps(const std::filesystem::path& index);
  void register_map(std::shared_ptr<const world::GardenMap> map);
  void set_initializer(std::function<void(world::WorldInstance&)> initializer);
  [[nodiscard]] world::WorldInstance* find_world(std::string_view map) const;
  [[nodiscard]] world::WorldInstance* world_for(core::AccountId account) const;
  // Per-mound private arena instances. Each Termite Mound gets a unique mound
  // key and its own dedicated arena world built from an embedded arena map
  // (ant_hole1..5). The client renders the arena by its mapId while the server
  // keeps every mound's arena separate, so 20 mounds = 20 live rooms.
  [[nodiscard]] world::WorldInstance* ensure_mound_world(const std::string& mound_key,
                                                         const std::string& map_id);
  [[nodiscard]] world::WorldInstance* find_mound_world(std::string_view mound_key) const;
  // Where a mound guest returns to. The private arena is freed when its last
  // guest leaves.
  struct MoundExit {
    world::WorldInstance* world{};
    core::Vec2 position{};
  };
  [[nodiscard]] std::optional<MoundExit> leave_mound(core::AccountId account);
  // Diagnostic channel to data/local/mound.log (stdout of the host is piped away).
  void mound_debug(const std::string& text);
  // After a guest leaves a room, the same mound must not pull him in again until
  // he walks away from it. Without this the flower, which no longer collides
  // with the mound, was re-entered the moment it stood on the entrance.
  void arm_mound_reentry(core::AccountId account);
  // The close button leaves a room without any map switch: ownership returns to
  // the overworld, the guest record is dropped and the room stays as it is. The
  // session then starts over on the overworld like a normal leave.
  world::WorldInstance* abandon_mound(core::AccountId account);
  // Overworld spot remembered for this account, without touching the room.
  [[nodiscard]] std::optional<MoundExit> mound_exit_hint(core::AccountId account) const;
  [[nodiscard]] const auto& mound_worlds() const { return mound_worlds_; }
  // Detects players touching a Termite Mound, stocks its private arena with the
  // 40-mob colony, and releases guests when the colony is cleared or the 10-minute
  // timer expires. Driven from step(); safe to call every tick.
  void update_termite_mounds();
  [[nodiscard]] const auto& worlds() const { return worlds_; }
  [[nodiscard]] const auto& maps() const { return maps_; }
  [[nodiscard]] const auto& operations() const { return operations_; }
  void remember(core::AccountId account, world::WorldInstance& world);
  bool restore_map(core::AccountId account, const std::string& map);
  // The authenticated start-page session checks discovery and idle state.
  bool select_start_map(core::AccountId account, const std::string& map);
  void step(double dt);
  TransferOperation transfer(core::AccountId account, core::ConnectionId connection,
                             core::LifeId expected_life, std::string destination,
                             std::string destination_point, std::string key = {},
                             bool allow_dead = false);
  // Ownership commits before delivery; only a receipt for the destination
  // baseline closes the operation. Socket replacement keeps the same owner.
  void confirm_projection(core::AccountId account, const world::WorldInstance& destination);
  // Development helpers still use authority and geometry, never browser state.
  bool position_at_warp(core::AccountId account, std::uint32_t object_id);
  // Global loot multiplier for every player, applied to all current and future
  // worlds. 1 = normal drops.
  void set_loot_multiplier(int mult);
  [[nodiscard]] int loot_multiplier() const { return loot_multiplier_; }
  void set_xp_multiplier(int mult);
  [[nodiscard]] int xp_multiplier() const { return xp_multiplier_; }
  // Drop mode for every world: 1 = shared drops, 2 = private drops (each
  // contributor sees and picks up only their own loot). Applied to all current
  // and future worlds.
  void set_drop_mode(int mode);
  [[nodiscard]] int drop_mode() const { return drop_mode_; }

 private:
  world::WorldInstance* ensure_world(const std::string& map);
  static std::optional<core::Vec2> safe_point(const world::GardenMap& map, core::Vec2 origin);
  world::WorldInstance& primary_;
  std::shared_ptr<const world::WorldCatalog> catalog_;
  std::function<void(world::WorldInstance&)> initializer_;
  std::map<std::string, std::shared_ptr<const world::GardenMap>> maps_;
  std::map<std::string, world::WorldInstance*> worlds_;
  std::map<std::string, std::unique_ptr<world::WorldInstance>> owned_;
  // Per-mound arena instances, keyed by unique mound key.
  std::map<std::string, std::unique_ptr<world::WorldInstance>> owned_mounds_;
  std::map<std::string, world::WorldInstance*> mound_worlds_;
  // Live state for each stocked mound arena: its expiry clock, the spawned
  // colony (for clear detection), and where each guest came from (for release).
  struct MoundArena {
    double expires_at{0.0};
    // Set when the colony is fully cleared; guests get a short grace window to
    // collect the payout before the arena releases them. 0 = not cleared yet.
    double cleared_at{0.0};
    // Last logged count of living colony members (-1 = nothing logged yet).
    int logged_alive{-1};
    // The mound's rarity, inherited by every colony member and the payout.
    world::Rarity rarity{world::Rarity::common};
    // The entrance mob in the overworld. It is destroyed when the room is
    // cleared or expires, exactly like a defeated Termite Mound.
    core::EntityId mound;
    core::Vec2 mound_position;
    // Overworld map that holds this mound, kept even with no guests inside.
    std::string home_map;
    std::vector<core::EntityId> colony;
    // Kind and rarity of each colony member, in the same order, so the
    // survivors can be pushed out into the overworld when the room expires.
    std::vector<std::pair<world::Mob, world::Rarity>> colonists;
    std::map<core::AccountId, std::pair<std::string, core::Vec2>> guests;
  };
  std::map<std::string, MoundArena> mound_arenas_;
  // Re-entry guard: a returning guest stands next to the mound, and must not
  // be pulled back into a room during the next few seconds.
  // account -> {home map id, home-world elapsed time when the guard ends}.
  std::map<core::AccountId, std::pair<std::string, double>> mound_cooldown_;
  std::map<core::AccountId, std::string> mound_reentry_;
  // Where each guest stood before entering a mound. It outlives the room, so a
  // death inside the room can always return the player to a real map instead of
  // a deleted world (which shows as a black screen).
  std::map<core::AccountId, std::pair<std::string, core::Vec2>> mound_exits_;
  // Guests seen dead inside a room. When the client brings them back to life
  // (Continue), they are transferred to the overworld checkpoint instead of
  // respawning inside the room.
  std::set<core::AccountId> mound_dead_;
  std::map<core::AccountId, world::WorldInstance*> owners_;
  std::map<std::pair<core::AccountId, std::string>, TransferOperation> operations_;
  std::map<core::AccountId, bool> warp_armed_;
  std::map<core::AccountId, core::LifeId> warp_lives_;
  struct WarpIngress {
    core::LifeId life;
    std::string portal;
    double started{};
  };
  std::map<core::AccountId, WarpIngress> warp_ingress_;
  int loot_multiplier_{1};
  int xp_multiplier_{1};
  int drop_mode_{2};
  std::uint64_t next_instance_{2}, next_operation_{1};
};

}  // namespace florr::app
