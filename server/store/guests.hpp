#pragma once

#include <sqlite3.h>

#include "core/talents.hpp"

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <functional>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

namespace florr::store {

// Stored in equipment/1 operation fingerprints; independent of client wire IDs.
namespace equipment_operation {
inline constexpr std::uint32_t swap = 2;
inline constexpr std::uint32_t select_loadout = 10;
inline constexpr std::uint32_t equip_from_inventory = 12;
inline constexpr std::uint32_t assign_secondary = 14;
inline constexpr std::uint32_t unequip_to_inventory = 23;
}  // namespace equipment_operation

struct Guest {
  std::string token;
  bool restored;
};

struct Passkey {
  std::string credential_id, account, public_key, user_handle;
  std::int32_t algorithm{};
  std::uint32_t sign_count{};
};
struct WorldProgress {
  std::string map_id, checkpoint_map, checkpoint_id;
  int tier{};
  std::uint64_t last_touched{}, death_count{};
  bool eligible{true};
};

struct InventoryEntry {
  std::uint32_t type{};
  int rarity{};
  std::int64_t count{};
};

struct MobDefeatCount {
  std::uint32_t type{};
  std::uint8_t rarity{};
  std::uint32_t count{};
};

struct EquipmentEntry {
  std::uint32_t slot{};
  std::uint32_t type{};
  int rarity{};
  bool operator==(const EquipmentEntry&) const = default;
};

struct SavedLoadout {
  std::uint32_t index{};
  std::vector<EquipmentEntry> equipment;
  float zoom{1};
  bool operator==(const SavedLoadout&) const = default;
};

struct PlayerSettings {
  std::vector<SavedLoadout> loadouts;
  bool auto_save{true};
  std::optional<std::uint32_t> selected_loadout;
};

struct EconomyResult {
  bool committed{}, replayed{}, success{};
  std::uint64_t version{};
  std::uint32_t produced{}, consumed{};
  std::string error;
};

struct CraftRoll {
  double value{};
  std::uint32_t failure_loss{};
};

struct PickupResult {
  bool committed{};
  bool replayed{};
  std::uint64_t version{};
  std::int64_t count{};
  std::string error;
};

struct PickupOutbox {
  std::string key;
  std::uint32_t type{};
  int rarity{};
  std::int64_t count{};
  std::uint64_t version{};
};

struct NameResult {
  bool committed{};
  bool replayed{};
  std::uint64_t version{};
  std::string name;
  std::string error;
};

class Guests {
 public:
  explicit Guests(const std::filesystem::path& path);
  ~Guests();
  Guests(const Guests&) = delete;
  Guests& operator=(const Guests&) = delete;
  Guest identify(const std::string& token);
  [[nodiscard]] bool has_passkey(const std::string& token) const;
  [[nodiscard]] std::optional<Passkey> passkey(const std::string& credential_id) const;
  bool add_passkey(const Passkey& credential);
  // Compare-and-swap serializes assertion counters across sockets/processes.
  bool advance_passkey_counter(const std::string& credential_id, std::uint32_t previous,
                               std::uint32_t next);
  // Inventory counts include equipped copies. The first admission grants the
  // starter once, including for accounts created before starter grants existed.
  bool ensure_starter(const std::string& token);
  [[nodiscard]] std::vector<EquipmentEntry> equipment(const std::string& token) const;
  // Counts include equipped copies; all mutations serialize with pickup transactions.
  EconomyResult change_equipment(const std::string& token, const std::string& key,
                                 std::uint32_t operation, const std::vector<EquipmentEntry>& items,
                                 std::optional<std::uint32_t> loadout_index = std::nullopt);
  [[nodiscard]] PlayerSettings settings(const std::string& token) const;
  // Advancements: 142 bytes, one per achievement index (achievements.txt),
  // 255 = completed. Persisted per account; tracker fills it in session.cpp.
  [[nodiscard]] std::vector<std::uint8_t> achievements(const std::string& token) const;
  void save_achievements(const std::string& token, const std::vector<std::uint8_t>& progress);
  // Unified achievement tracker. Evaluates every achievement from the stored
  // stats (see achievements.hpp), persists the 142-byte progress blob, and --
  // only when something new completed -- bumps the profile version so
  // Session::append_profile_update re-sends the profile. That re-send is what
  // lets the original client notice the new completion and draw its unlock
  // popup. Returns the achievement indices completed by this call.
  std::vector<std::uint32_t> sync_achievements(const std::string& token);
  struct AdvStats {
    std::int64_t crafts{};
    std::int64_t craft_fail{};
    std::int64_t r[7]{};
  };
  void record_craft(const std::string& token, std::uint32_t output_rarity, bool success);
  [[nodiscard]] AdvStats adv_stats(const std::string& token) const;
  // Settings merge the supplied saved slots without consuming or equipping items.
  // A saved descriptor can outlive ownership; applying it still validates inventory.
  EconomyResult save_settings(const std::string& token, const std::string& key,
                              const std::vector<SavedLoadout>& loadouts,
                              std::optional<bool> auto_save = std::nullopt);
  EconomyResult craft(const std::string& token, const std::string& key, std::uint32_t type,
                      int rarity, std::uint32_t selected, std::uint32_t observed_count,
                      const std::function<CraftRoll()>& next_roll);
  // Oracle: guaranteed upgrade at a fixed cost per rarity (wiki Oracle table).
  // Consumes `cost[rarity]` copies of {type,rarity} and produces one {type,rarity+1}.
  EconomyResult oracle_craft(const std::string& token, const std::string& key, std::uint32_t type,
                             int rarity);
  // Trader: exchanges one petal for a Coin of the same rarity (Coin is petal 74).
  EconomyResult trader_trade(const std::string& token, const std::string& key, std::uint32_t type,
                             int rarity);
  // Titan: forges five Super (rarity 7) petals of a type into one Unique (rarity 9).
  EconomyResult titan_forge(const std::string& token, const std::string& key, std::uint32_t type);

  // `drop_key` is a server-generated persistent identity, shared by every
  // claimant. Never use a client request number or a wire handle here.
  PickupResult pickup(const std::string& token, const std::string& drop_key, std::uint32_t type,
                      int rarity, std::int64_t count = 1,
                      const std::string& rules_version = "w2-local-pickup/1");
  [[nodiscard]] std::vector<InventoryEntry> inventory(const std::string& token) const;
  // Admin: remove up to `count` copies of {type,rarity} from the stored inventory.
  // Mirrors pickup() in reverse: decrements the balance, prunes empty rows and
  // bumps the profile version so append_profile_update pushes the refreshed
  // profile to any live client. Returns the number of copies actually removed.
  std::int64_t admin_remove_items(const std::string& token, std::uint32_t type, int rarity,
                                  std::uint32_t count);
  void record_mob_defeat(const std::string& token, const std::string& key, std::uint32_t type,
                         std::uint8_t rarity, std::uint32_t experience);
  [[nodiscard]] std::vector<MobDefeatCount> mob_defeats(const std::string& token) const;
  [[nodiscard]] std::int64_t experience(const std::string& token) const;
  // Star balance: the profile's first ZigZag i64 and the shop currency. A
  // negative delta spends and never drops below zero; the profile version is
  // bumped so a live client refreshes.
  [[nodiscard]] std::int64_t stars(const std::string& token) const;
  std::int64_t add_stars(const std::string& token, std::int64_t delta);
  // Daily drop bonus. The window lasts `bonus_active_seconds` from activation,
  // then waits until `bonus_cycle_seconds` from that same activation. Every
  // activation advances the streak; the seventh one gives x12 instead of x7.
  struct BonusState {
    std::int64_t activated_at{};
    int multiplier{};
    int streak{};
    bool auto_activate{true};
  };
  // The client draws the bonus timer itself: it treats the activation time as
  // active for 3600 s (0x1.c2p+11) and as cooling down for 82800 s. Keep the
  // server on the same numbers so the screen and the loot rolls agree.
  static constexpr std::int64_t bonus_active_seconds = 7200;
  static constexpr std::int64_t bonus_cycle_seconds = 86400;
  [[nodiscard]] BonusState bonus(const std::string& token) const;
  [[nodiscard]] BonusState activate_bonus(const std::string& token, std::int64_t now);
  void set_bonus_auto(const std::string& token, bool value);
  // Admin wipe: clears inventory, equipment, talents, defeat records and
  // experience, and bumps the profile version so the client refreshes.
  void reset_profile(const std::string& token);
  [[nodiscard]] core::TalentSet talents(const std::string& token) const;
  // An absent ID resets all talents. Individual refunds also remove dependants.
  // Uses the same durable request ledger as equipment and crafting.
  EconomyResult change_talents(const std::string& token, const std::string& key,
                              std::optional<std::uint32_t> talent, bool unlock = true);
  // The permanent nickname is empty until the original client's name dialog
  // commits once. A committed name is never replaced by a later request.
  [[nodiscard]] std::string name(const std::string& token) const;
  NameResult set_name(const std::string& token, const std::string& name);
  [[nodiscard]] std::uint64_t profile_version(const std::string& token) const;
  [[nodiscard]] std::uint64_t pickup_count() const;
  // Notifications are available only after the inventory and operation commit.
  [[nodiscard]] std::vector<PickupOutbox> pending_pickups(const std::string& token,
                                                          std::size_t limit = 128) const;
  void acknowledge_pickup(const std::string& token, const std::string& drop_key);
  [[nodiscard]] std::optional<WorldProgress> world_progress(const std::string& token) const;
  [[nodiscard]] std::vector<std::string> visited_maps(const std::string& token) const;
  void save_world_progress(const std::string& token, const WorldProgress& progress);

 private:
  sqlite3* db_{};
  mutable std::mutex mutex_;
  bool ensure_starter_locked(const std::string& token);
};
}  // namespace florr::store
