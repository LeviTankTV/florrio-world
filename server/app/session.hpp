#pragma once

#include "auth/passkey.hpp"
#include "core/id.hpp"
#include "sim/player_input.hpp"
#include "store/guests.hpp"
#include "wire/codec.hpp"
#include "wire/equipment_projection.hpp"
#include "world/world_instance.hpp"

#include <array>
#include <chrono>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <span>
#include <string>
#include <vector>
#include <utility>

namespace florr::app {
class WorldRouter;

using Bytes = std::vector<std::uint8_t>;
struct Result {
  std::vector<Bytes> frames;
  bool close{};
  std::string reason;
};
enum class ProjectionStep : std::uint8_t {
  delta = 1,
  deleted = 2,
  reused = 3,
  old_deleted = 4,
  stale = 5
};
// A client group pools up to five physical sockets. Codec state belongs to
// each socket; request sequencing and the projected world belong to the group.
struct LogicalSession {
  // Diagnostics group id for one logical client. The original client may open
  // several physical World sockets that all resume into this one world state.
  std::uint64_t group{};
  std::string identity, connection_token, name;
  auth::Challenge passkey_challenge;
  std::uint32_t epoch{}, world_tick{}, last_confirmed_tick{}, request_ack{}, reliable_sequence{2};
  std::uint32_t last_projection_tick{};
  // The original client opens on a start page until it asks to play. This
  // session state is the server's authority over that transition; it is not
  // inferred from a view flag or written into browser memory.
  bool playing{}, spawn_pending{}, start_page_pending{}, start_page_map_pending{};
  // Ticks to wait before the start page is sent after a room exit: the client
  // must finish loading the overworld map behind it first.
  int start_page_delay{};
  // Set by a room exit: the start page is sent only in the tick that delivers
  // the destination baseline, never while the map is still switching.
  bool start_page_after_baseline{};
  // Selected biome for the start-page background; empty = follow current world.
  std::string start_map_override;
  core::AccountId account;
  std::uint64_t control_connection{};
  // The socket that last established the ordered world projection stream.
  // A replacement publisher must replay/rebuild before committing new ticks.
  std::uint64_t publisher_connection{};
  core::LifeId life;
  core::EntityId body;
  std::map<core::EntityId, std::uint32_t> wire_handles;
  wire::Equipment equipment{};
  std::map<core::EntityId, wire::Equipment> last_equipment;
  std::map<core::EntityId, wire::TalentBits> last_talents;
  struct PetalSlotProjection {
    std::uint32_t handle{};
    std::uint8_t health{};
    std::uint16_t recharge{};
    std::optional<std::uint32_t> counter;
    bool disabled{};
  };
  std::array<PetalSlotProjection, world::active_loadout_slots> petal_slots{};
  float view_zoom{1};
  std::map<core::EntityId, world::WorldEntityView> last_entities;
  struct RetiringEntity {
    double expires{};
    core::EntityId pickup_target;
  };
  std::map<core::EntityId, RetiringEntity> retiring_entities;
  std::uint64_t profile_version{}, sent_profile_version{}, event_cursor{};
  std::size_t chat_seen{};
  // Notices queued by Sessions::chat_local and flushed as notice commands on
  // this session's next tick. Each entry carries its RGB colour.
  std::vector<std::pair<std::string, std::uint32_t>> pending_notices;
  // Notices that wait for a fixed moment (for example the chat line about a
  // crafted Super petal, which the original shows after the craft animation).
  struct DelayedNotice {
    double due{};  // steady_clock seconds
    std::string text;
    std::uint32_t colour{};
  };
  std::vector<DelayedNotice> delayed_notices;
  std::uint32_t profile_delivery_tick{};
  bool follow_pending{};
  bool world_baseline{};
  bool transfer_pending{};
  std::vector<std::uint32_t> portal_handles;
  std::uint32_t transfer_source_handle{};
  std::uint32_t transfer_source_flags{};
  bool transfer_source_spin_completed{};
  core::Vec2 transfer_source_position;
  std::optional<core::Vec2> transfer_source_portal;
  double transfer_source_radius{25};
  double transfer_petal_speed{};
  struct TransferPetal {
    std::uint32_t handle{};
    core::Vec2 offset;
    double radius{};
    std::uint16_t angle{};
  };
  std::vector<TransferPetal> transfer_source_petals;
  enum class TransferAnimation { none, queued, spinning, retiring, departing };
  TransferAnimation transfer_animation{};
  std::chrono::steady_clock::time_point transfer_animation_started;
  bool world_progress_pending{};
  std::uint32_t receipt_floor{};
  bool fixture_mode{};
  std::optional<sim::PlayerInput> pending_input;
  world::WorldInstance* world{};
  std::uint32_t next_handle{32772};
  std::vector<std::uint32_t> reusable_handles;
  std::set<std::uint32_t> allocated_handles;
  std::vector<std::uint32_t> pending_deletions;
  std::uint32_t entity_handle{32769};
  // Projections committed to this world but not yet acknowledged by a client
  // receipt, in commit order. The original client keeps its retained world
  // across a physical socket close, so a resume replays exactly these records,
  // one frame per projection: re-sending a full world rebuild duplicates its
  // region/view components and crashes the original renderer, and merging the
  // frames would apply a deleted entity's sparse update after its deletion
  // (2026-11-30 browser evidence, W1-unconfirmed).
  struct PendingProjection {
    std::vector<Bytes> records;
    std::vector<std::uint32_t> deleted;
    std::uint32_t tick{};
    std::vector<Bytes> commands{};
  };
  std::vector<PendingProjection> pending;
  // Center of Garden's embedded respawn_area rectangle, a local W1 fixture.
  float entity_x{20736}, entity_y{24320};
  std::uint8_t projection_phase{};
  std::set<std::uint64_t> connections, unsupported;
  std::string last_unsupported_payload;
  std::uint64_t accepted_requests{}, input_requests{}, renderer_state_requests{},
      scale_telemetry_requests{}, duplicate_requests{}, gap_requests{}, stale_frames{}, receipts{};
  std::uint64_t older_receipts{}, future_receipts{};
  std::uint64_t resync_count{}, full_resyncs{};
  std::chrono::steady_clock::time_point last_seen;
};
class Sessions {
 public:
  explicit Sessions(store::Guests& guests, world::WorldInstance* world = nullptr,
                    std::string rules_version = "w2-local-pickup/1", WorldRouter* router = nullptr,
                    auth::PasskeyConfig passkeys = {})
      : guests_(guests), rules_version_(std::move(rules_version)), world_(world), router_(router),
        passkeys_(std::move(passkeys)) {}
  [[nodiscard]] world::WorldInstance* world() const { return world_; }
  // Called by the world's pickup phase. SQLite commits before the world removes
  // a drop or emits its pickup event.
  bool commit_checkpoint(core::AccountId account, const world::CheckpointProgress& progress);
  bool commit_pickup(core::AccountId account, const world::DroppedItem& drop);
  bool commit_mob_defeat(const world::MobDefeat& defeat);
  // Admin wipe: clears the stored profile (inventory/equipment/talents/XP)
  // and refreshes the live world state of any online session for the account.
  bool reset_profile(core::AccountId account);
  // Admin: remove up to count copies of the client {type,rarity} petal from the
  // account's stored inventory. Returns copies removed, or -1 if the account is
  // unknown to this server.
  std::int64_t admin_remove(core::AccountId account, std::uint32_t type, int rarity,
                            std::uint32_t count);
  // Sets the permanent nickname for a guest identity (token). Works at any
  // level (the frozen client only shows its own dialog from level 10). Updates
  // the live session's world name when online; the client picks up the new
  // profile automatically via the profile-version resync on the next tick.
  store::NameResult set_name(const std::string& identity, const std::string& name);
  // Daily drop bonus, exposed for the admin routes and the ready transition.
  store::Guests::BonusState bonus_state(const std::string& identity);
  store::Guests::BonusState activate_bonus(const std::string& identity);
  void set_bonus_auto(const std::string& identity, bool value);
  // Chat relay: players post messages; every session drains the log each tick
  // and shows them as chat notices. v1 uses the notice channel (no dedicated
  // server->client chat command id recovered from the client yet).
  void post_chat(std::string from, std::string text) {
    chat_log_.emplace_back(std::move(from), std::move(text));
  }
  // Deliver a notice to one specific online account (squad/guild/whisper chat
  // and command feedback). Queued on the target's session and flushed next tick.
  void notice_account(core::AccountId account, std::string message);
  // Map-join overlay (web/local.js): the browser posts the guest token plus a
  // start-map choice ("sewers"/"ant_hell"; empty clears). The choice is stored
  // per account for 5 minutes and bound to live sessions immediately; the next
  // Ready consumes it and moves the authoritative spawn into that map instance.
  struct OverlayResult {
    bool ok = false;
    std::string error;
    std::string map;
    core::AccountId account{};
  };
  OverlayResult overlay_select(const std::string& token, const std::string& map);
  // Map + whether the account currently has a live in-world session (the web
  // overlay hides itself while the player is in the world).
  struct OverlayInfo {
    std::string map;
    bool in_world = false;
  };
  OverlayInfo overlay_info(const std::string& token);
  // Local chat: the original client renders chat lines only from server
  // notices, so a posted message becomes one notice for the sender and every
  // playing session in the same world.
  void chat_local(LogicalSession& state, const std::string& text);
  // Global chat line for a successful craft of a Super or rarer petal.
  void announce_craft(const std::string& player, world::Petal petal, int rarity,
                      std::uint32_t count);
  // Squad / guild state and the chat-command handlers that drive them. The
  // original client sends these as chat text (/squad-create, /squad-join <code>,
  // /squad-invite <name>, /squad-leave, /squad <msg>, /guild-create <name> <tag>,
  // /guild-invite <name>, /guild-leave, /guild <msg>, /guild-motd <text>,
  // /guild-transfer-leader <name>, /guild-kick <name>, /w <name> <msg>). Delivery
  // is notice-based because the recovered protocol has no dedicated squad/guild
  // server->client command.
  struct Squad {
    std::uint32_t code{};
    std::vector<core::AccountId> members;  // up to 4
  };
  struct Guild {
    std::string name;
    std::string tag;
    std::string motd;
    core::AccountId leader{};
    std::vector<core::AccountId> members;
  };
  void handle_squad_guild_chat(LogicalSession& state, const std::string& text,
                               std::uint64_t channel, const std::string& target);

 private:
  friend class Session;
  store::Guests& guests_;
  std::string rules_version_;
  world::WorldInstance* world_{};
  WorldRouter* router_{};
  auth::PasskeyConfig passkeys_;
  std::map<std::string, std::shared_ptr<LogicalSession>> sessions_;
  std::map<std::string, std::weak_ptr<LogicalSession>> by_identity_;
  // A queued defeat can still commit after its logical session expires.
  std::map<core::AccountId, std::string> known_accounts_;
  std::uint64_t next_connection_{1}, next_group_{1};
  std::vector<std::pair<std::string, std::string>> chat_log_;
  // Squad / guild registries (in-memory; guilds are re-created per server run
  // until persisted). squads_ is keyed by join code; guilds_ by tag.
  std::map<std::uint32_t, Squad> squads_;
  std::map<core::AccountId, std::uint32_t> player_squad_;
  std::map<std::string, Guild> guilds_;
  std::map<core::AccountId, std::string> player_guild_;
  // Pending guild invites: invited account -> guild tag, with an expiry tick.
  struct GuildInvite {
    std::string tag;
    core::AccountId inviter{};
    std::uint64_t expires{};
  };
  std::map<core::AccountId, GuildInvite> guild_invites_;
  // Overlay start-map selections: account -> map with expiry.
  struct OverlayEntry {
    std::string map;
    std::chrono::steady_clock::time_point expires{};
  };
  std::map<core::AccountId, OverlayEntry> overlays_;
  std::string overlay_take(core::AccountId account);
  std::uint32_t next_squad_code_{1000};
  void squad_create(LogicalSession& state);
  void squad_join(LogicalSession& state, const std::string& code_text);
  void squad_invite(LogicalSession& state, const std::string& name);
  void squad_leave(LogicalSession& state);
  void squad_chat(LogicalSession& state, const std::string& text);
  void guild_create(LogicalSession& state, const std::string& name, const std::string& tag);
  void guild_invite(LogicalSession& state, const std::string& name);
  void guild_leave(LogicalSession& state);
  void guild_chat(LogicalSession& state, const std::string& text);
  void guild_motd(LogicalSession& state, const std::string& text);
  void guild_transfer(LogicalSession& state, const std::string& name);
  void guild_kick(LogicalSession& state, const std::string& name);
  void whisper(LogicalSession& state, const std::string& target_name, const std::string& text);
  // Resolve an online player by their displayed name (case-insensitive). Returns
  // false when nobody matches or several do (ambiguous), matching the client's
  // "target not found" behaviour closely enough for commands.
  bool find_online_by_name(const std::string& name, core::AccountId& out) const;
  std::string display_name(const LogicalSession& state) const;
  std::string name_of(core::AccountId account) const;
  void prune();
  std::shared_ptr<LogicalSession> create(const std::string& account_token);
  void bind_identity(LogicalSession& state, const std::string& identity);
  std::shared_ptr<LogicalSession> resume(const std::string& connection_token);
  bool current(const std::shared_ptr<LogicalSession>& state) const;
};
class Session {
 public:
  explicit Session(Sessions& sessions) : sessions_(sessions) {}
  ~Session() { disconnect(); }
  Session(const Session&) = delete;
  Session& operator=(const Session&) = delete;
  Result receive(std::span<const std::uint8_t> bytes);
  Result tick();
  bool publishes() const;
  Result notice(std::string message);
  // Development-only fixture: deliver opaque command bytes as one reliable
  // command, so a browser probe can discover unconsumed server commands.
  Result raw_command(Bytes command);
  Result project(ProjectionStep step);
  // Development-only fixture control: forget the consumer's confirmed tick and
  // the replayable projection backlog so the next resume exercises the
  // full-rebuild recovery path instead of a pending-record replay. It changes
  // no projected world state and is only reachable from the dev host.
  void forget_confirmation();
  void disconnect();
  // Activate the daily bonus when its cycle is over and hand the current
  // window to the world instance that holds this flower.
  void apply_bonus_window();
  std::string diagnostic() const;
  core::AccountId account() const { return state_ ? state_->account : core::AccountId{}; }
  std::string name() const { return state_ ? state_->name : std::string(); }
  std::uint64_t group() const { return state_ ? state_->group : 0; }
  world::WorldInstance* active_world() const { return state_ ? state_->world : nullptr; }
  std::string request_transfer(std::string map, std::string warp, std::string operation = {});
  bool position_at_warp(std::uint32_t object);
  bool position_at_checkpoint(std::uint32_t object);
  bool prepare_rescue(Session& target);

 private:
  Sessions& sessions_;
  wire::Codec codec_;
  std::shared_ptr<LogicalSession> state_;
  std::uint64_t connection_{};
  bool identified_{}, closed_{};
  std::uint64_t received_{}, sent_{};
  Result unsupported(std::uint64_t code, std::string reason);
  void leave_world();
  Result tick_world();
  Result resume_world();
  void append_profile_update(std::vector<Bytes>& frames, std::uint32_t tick);
  void refresh_equipment();
  std::string select_start_map(std::uint32_t selector);
  void sync_world();
  void persist_world_progress();
};
}  // namespace florr::app
