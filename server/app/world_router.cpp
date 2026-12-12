#include "app/world_router.hpp"

#include "core/json.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <fstream>
#include <iostream>
#include <random>
#include <set>
#include <stdexcept>

namespace florr::app {
namespace {
// Plain diagnostic trail for the private rooms. The host's own output is piped
// into the launcher, so a file is the one place that can be read afterwards.
void mound_log(const std::string& line) {
  std::ofstream out("data/local/mound.log", std::ios::app);
  out << line << std::endl;
}
}  // namespace
const char* transfer_phase_name(TransferPhase phase) {
  switch (phase) {
    case TransferPhase::requested:
      return "requested";
    case TransferPhase::reserved:
      return "reserved";
    case TransferPhase::detached:
      return "detached";
    case TransferPhase::active:
      return "active";
    case TransferPhase::completed:
      return "completed";
    case TransferPhase::rejected:
      return "rejected";
    case TransferPhase::rolled_back:
      return "rolled-back";
  }
  return "unknown";
}
WorldRouter::WorldRouter(world::WorldInstance& primary,
                         std::shared_ptr<const world::WorldCatalog> catalog)
    : primary_(primary), catalog_(std::move(catalog)), next_instance_(primary.id().value() + 1) {
  worlds_.emplace(primary.map().map_id(), &primary);
}
void WorldRouter::register_map(std::shared_ptr<const world::GardenMap> map) {
  if (!map || map->map_id().empty() || maps_.contains(map->map_id())) {
    throw std::invalid_argument("Duplicate or invalid world resource");
  }
  maps_.emplace(map->map_id(), std::move(map));
}
void WorldRouter::load_maps(const std::filesystem::path& index) {
  const auto root = core::load_json(index, 8 * 1024 * 1024);
  if (root.at("schema").as_string() != "world.map-index/1") {
    throw core::JsonError("Unsupported world map index");
  }
  const auto base = std::filesystem::weakly_canonical(index.parent_path());
  for (const auto& entry : root.at("maps").items()) {
    if (!entry.at("enabled").as_bool()) {
      continue;
    }
    const auto path = std::filesystem::weakly_canonical(base / entry.at("compiled").as_string());
    const auto relative = path.lexically_relative(base);
    if (relative.empty() || *relative.begin() == "..") {
      throw core::JsonError("World map path leaves the package");
    }
    auto map = std::make_shared<world::GardenMap>(
        world::GardenMap::load(path, entry.at("sha256").as_string()));
    if (map->map_id() != entry.at("mapId").as_string()) {
      throw core::JsonError("World map identity differs from its index");
    }
    if (map->map_id() != primary_.map().map_id()) {
      map->prepare_navigation();
    }
    register_map(std::move(map));
  }
  primary_.map().prepare_navigation();
}
void WorldRouter::set_initializer(std::function<void(world::WorldInstance&)> initializer) {
  initializer_ = std::move(initializer);
}
world::WorldInstance* WorldRouter::find_world(std::string_view map) const {
  const auto found = worlds_.find(std::string(map));
  return found == worlds_.end() ? nullptr : found->second;
}
world::WorldInstance* WorldRouter::ensure_world(const std::string& map) {
  // Mound arena destinations use the synthetic key "mound:<mound_key>|<map_id>".
  // The client still renders the embedded arena map (ant_hole1..5) by map_id;
  // only the server-side instance is unique per Termite Mound.
  if (map.rfind("mound:", 0) == 0) {
    const auto spec = map.substr(6);
    const auto sep = spec.find('|');
    if (sep == std::string::npos) {
      return nullptr;
    }
    return ensure_mound_world(spec.substr(0, sep), spec.substr(sep + 1));
  }
  if (auto* found = find_world(map)) {
    return found;
  }
  const auto resource = maps_.find(map);
  if (resource == maps_.end()) {
    return nullptr;
  }
  // Per-run spawn seed: worlds used to share the hardcoded seed 1, so every
  // server restart respawned identical mobs at identical coordinates. WORLD_SEED
  // env restores a fixed seed for reproducible/audited runs.
  std::uint64_t seed = 1;
  if (const char* env_seed = std::getenv("WORLD_SEED")) {
    seed = std::strtoull(env_seed, nullptr, 10);
  } else {
    std::random_device entropy;
    seed = entropy() ^ (static_cast<std::uint64_t>(
                           std::chrono::steady_clock::now().time_since_epoch().count()) *
                       0x9E3779B97F4A7C15ull);
  }
  auto instance = std::make_unique<world::WorldInstance>(core::WorldInstanceId(next_instance_++),
                                                         resource->second, seed, catalog_);
  if (initializer_) {
    initializer_(*instance);
  }
  // New worlds inherit the current global loot multiplier.
  instance->set_loot_multiplier(loot_multiplier_);
  instance->set_xp_multiplier(xp_multiplier_);
  instance->set_drop_mode(drop_mode_);
  auto* result = instance.get();
  owned_.emplace(map, std::move(instance));
  worlds_.emplace(map, result);
  return result;
}
world::WorldInstance* WorldRouter::find_mound_world(std::string_view mound_key) const {
  const auto found = mound_worlds_.find(std::string(mound_key));
  return found == mound_worlds_.end() ? nullptr : found->second;
}
world::WorldInstance* WorldRouter::ensure_mound_world(const std::string& mound_key,
                                                      const std::string& map_id) {
  if (auto* found = find_mound_world(mound_key)) {
    return found;
  }
  const auto resource = maps_.find(map_id);
  if (resource == maps_.end()) {
    return nullptr;
  }
  std::uint64_t seed = 1;
  if (const char* env_seed = std::getenv("WORLD_SEED")) {
    seed = std::strtoull(env_seed, nullptr, 10);
  } else {
    std::random_device entropy;
    seed = entropy() ^ (static_cast<std::uint64_t>(
                           std::chrono::steady_clock::now().time_since_epoch().count()) *
                       0x9E3779B97F4A7C15ull);
  }
  auto instance = std::make_unique<world::WorldInstance>(core::WorldInstanceId(next_instance_++),
                                                         resource->second, seed, catalog_);
  if (initializer_) {
    initializer_(*instance);
  }
  instance->set_loot_multiplier(loot_multiplier_);
  instance->set_xp_multiplier(xp_multiplier_);
  instance->set_drop_mode(drop_mode_);
  auto* result = instance.get();
  owned_mounds_.emplace(mound_key, std::move(instance));
  mound_worlds_.emplace(mound_key, result);
  return result;
}
void WorldRouter::update_termite_mounds() {
  // Entry: a living player touching a Termite Mound mob enters that mound's own
  // private arena. Transfers are collected and applied after the scan so we never
  // mutate the player records we are iterating.
  struct Entry {
    core::AccountId account;
    core::ConnectionId connection;
    core::LifeId life;
    std::string destination;
    world::WorldInstance* arena{};
  };
  std::vector<Entry> entries;
  for (auto& [name, instance] : worlds_) {
    for (const auto& [account, player] : instance->players().records()) {
      // Skip records whose owner has moved on (departed or transferred away).
      if (world_for(account) != instance) continue;
      if (player.phase != sim::PlayerPhase::alive || !player.controller.valid()) continue;
      const auto* body = instance->bodies().find(player.body);
      if (!body || !body->alive) continue;
      bool pending = false;
      for (const auto& [op_id, op] : operations_) {
        if (op.account == account && op.phase == TransferPhase::active) {
          pending = true;
          break;
        }
      }
      if (pending) continue;
      if (const auto guard = mound_cooldown_.find(account); guard != mound_cooldown_.end()) {
        if (guard->second.first == instance->map().map_id() &&
            instance->elapsed() < guard->second.second) {
          continue;
        }
        mound_cooldown_.erase(guard);
      }
      const auto nearby = instance->entities_in_interest(body->position, 240);
      for (const auto& e : nearby) {
        if (e.kind != world::EntityKind::mob || e.mob != world::Mob::termite_mound || !e.alive) {
          continue;
        }
        const double entrance_distance = (e.position - body->position).length();
        // The native client draws the mound larger than its simulation radius, so
        // the entrance trigger uses the drawn size as well. Standing at the rim of
        // the visible circle must always enter.
        // The mound has no collision, so the flower walks onto it: entering at
        // half of its body radius keeps the room from grabbing anyone who only
        // passes near the picture.
        const double trigger = std::max(e.radius * 0.5, 160.0);
        if (const auto guard = mound_reentry_.find(account); guard != mound_reentry_.end()) {
          if (guard->second != instance->map().map_id()) {
            mound_reentry_.erase(guard);
          } else if (entrance_distance > trigger * 3.0 + 300.0) {
            mound_reentry_.erase(guard);
          } else {
            continue;
          }
        }
        if (entrance_distance > trigger) {
          if (entrance_distance < trigger + 600.0) {
            mound_log("entry-miss account=" + std::to_string(account.value()) + " key=" +
                      std::to_string(e.id.slot) + ":" + std::to_string(e.id.generation) +
                      " distance=" + std::to_string(static_cast<int>(entrance_distance)) +
                      " radius=" + std::to_string(static_cast<int>(e.radius)) +
                      " trigger=" + std::to_string(static_cast<int>(trigger)));
          }
          continue;
        }
        // A mound's identity is its entity slot+generation; the key doubles as the
        // per-mound instance id and stays well under the 64-char destination cap.
        std::string key = std::to_string(e.id.slot) + ":" + std::to_string(e.id.generation);
        // Overworld mobs respawn, which bumps the entity generation. The room must
        // follow the mound slot, not the generation, or a respawned mound starts
        // with a brand new colony.
        const std::string slot_prefix = std::to_string(e.id.slot) + ":";
        for (const auto& [existing, stocked] : mound_arenas_) {
          (void)stocked;
          if (existing.rfind(slot_prefix, 0) == 0) {
            key = existing;
            break;
          }
        }
        const std::string arena_map =
            "ant_hole" + std::to_string(5 - std::min(4, static_cast<int>(e.rarity) / 2));
        auto* arena = ensure_mound_world(key, arena_map);
        if (!arena) continue;
        if (!mound_arenas_.count(key)) {
          MoundArena stocked;
          stocked.expires_at = arena->elapsed() + 600.0;  // 10-minute self-destruct
          stocked.rarity = e.rarity;
          stocked.mound = e.id;
          stocked.mound_position = e.position;
          stocked.home_map = instance->map().map_id();
          const auto origin = arena->spawn_point();
          // Spread the colony over the whole arena and keep a clear ring around
          // the entrance. The old tight spiral stacked every termite on the spawn
          // point, so a low-rarity flower died as soon as it appeared.
          const auto& region = arena->map().playable_region();
          std::uint64_t random = 0x9E3779B97F4A7C15ull ^
                                 (static_cast<std::uint64_t>(e.id.slot) * 0xD1B54A32D192ED03ull);
          const auto unit = [&]() {
            random ^= random << 13;
            random ^= random >> 7;
            random ^= random << 17;
            return static_cast<double>(random >> 11) * (1.0 / 9007199254740992.0);
          };
          int filled = 0;
          double clearance = 48.0;
          const auto colony_point = [&]() {
            const double min_x = region.min_x + 160.0;
            const double min_y = region.min_y + 160.0;
            const double span_x = std::max(1.0, region.max_x - region.min_x - 320.0);
            const double span_y = std::max(1.0, region.max_y - region.min_y - 320.0);
            for (int attempt = 0; attempt < 96; ++attempt) {
              const core::Vec2 candidate{min_x + span_x * unit(), min_y + span_y * unit()};
              if ((candidate - origin).length() < 420.0) continue;
              // reachable() = not blocked AND flood-fill reachable from the
              // entrance. blocked() alone let candidates land in the sealed void
              // outside the room's walls (no collision geometry there), spawning
              // the mob "behind the room" where nothing could ever reach it.
              if (!arena->map().reachable(candidate, clearance)) continue;
              return candidate;
            }
            // Fallback: expanding ring search for any reachable spot. The old
            // check-free 460px point could drop the mob inside a pillar.
            for (int ring = 1; ring <= 12; ++ring) {
              const double distance = 180.0 + 100.0 * static_cast<double>(ring);
              for (int step = 0; step < 20; ++step) {
                const double angle = 6.283185307179586 * static_cast<double>(step) / 20.0 +
                                     filled * 2.399963;
                const core::Vec2 candidate{origin.x + std::cos(angle) * distance,
                                           origin.y + std::sin(angle) * distance};
                if (candidate.x < region.min_x + clearance ||
                    candidate.x > region.max_x - clearance ||
                    candidate.y < region.min_y + clearance ||
                    candidate.y > region.max_y - clearance) {
                  continue;
                }
                if (!arena->map().reachable(candidate, clearance)) continue;
                return candidate;
              }
            }
            return origin + core::Vec2{std::cos(filled * 2.399963),
                                       std::sin(filled * 2.399963)} * 460.0;
          };
          // Wiki rarity split: in Super and higher mounds the Overmind keeps the
          // mound's own rarity while the rest of the colony is Ultra.
          const bool high_rarity = world::client_rarity(e.rarity) >= 7;
          // Intentional balance nerf (deviates from the wiki): a Mythic mound's
          // colony drops to Legendary, with only a few scattered stragglers kept
          // Mythic below. The Overmind still spawns at the mound's own (Mythic)
          // rarity, so a Mythic room ends with 4 Mythic mobs and the rest Legendary.
          const bool mythic_mound = world::client_rarity(e.rarity) == 5;
          const auto mob_rarity = high_rarity   ? world::Rarity::ultra
                                  : mythic_mound ? world::Rarity::legendary
                                                 : e.rarity;
          // The Overmind is always close to the entry so the player meets it at
          // once: a distant random spot made the boss look absent.
          const auto overmind_point = [&]() {
            const double body =
                arena->sample_mob_radius(world::Mob::termite_overmind, e.rarity);
            const double core = world::mob_core_radius(body);
            // The guest arrives at the room's spawn point. A body this large
            // covers it, and the transfer is rejected as a blocked destination,
            // so the boss stands at least its own body plus a margin away.
            const double nearest = body + 400.0;
            for (int ring = 0; ring < 6; ++ring) {
              const double distance = nearest + 120.0 * static_cast<double>(ring);
              for (int step = 0; step < 16; ++step) {
                const double angle = 6.283185307179586 * static_cast<double>(step) / 16.0 +
                                     0.2 * static_cast<double>(ring);
                const core::Vec2 point{origin.x + std::cos(angle) * distance,
                                       origin.y + std::sin(angle) * distance};
                if (point.x < region.min_x + core || point.x > region.max_x - core ||
                    point.y < region.min_y + core || point.y > region.max_y - core) {
                  continue;
                }
                if (!arena->map().reachable(point, core)) continue;
                return point;
              }
            }
            return colony_point();
          };
          int colony_seen = 0;
          const auto group = [&](world::Mob kind, int count, world::Rarity rarity) {
            if (kind == world::Mob::termite_overmind) {
              ++filled;
              stocked.colony.push_back(
                  arena->spawn_mob_from_catalog(kind, rarity, overmind_point()));
              stocked.colonists.emplace_back(kind, rarity);
              return;
            }
            // A Super Overmind is thirteen times its common size, so every mob
            // is placed with the clearance its own body needs. Otherwise it can
            // spawn inside a wall and the room can never be cleared.
            clearance =
                std::clamp(world::mob_core_radius(arena->sample_mob_radius(kind, rarity)), 48.0, 500.0);
            for (int i = 0; i < count; ++i) {
              ++filled;
              // Mythic-mound nerf: keep 3 scattered stragglers Mythic across the
              // 39-mob colony (spawn indices 6, 19, 32); the rest are Legendary.
              world::Rarity mob = rarity;
              if (mythic_mound && colony_seen >= 6 && (colony_seen - 6) % 13 == 0) {
                mob = world::Rarity::mythic;
              }
              stocked.colony.push_back(
                  arena->spawn_mob_from_catalog(kind, mob, colony_point()));
              stocked.colonists.emplace_back(kind, mob);
              ++colony_seen;
            }
            clearance = 48.0;
          };
          const auto overmind_group = [&](world::Mob kind, int count,
                                          world::Rarity rarity) {
            group(kind, count, rarity);
          };
          // Wiki: 1 Overmind + 26 Soldier + 8 Worker + 5 Baby, all at the mound's
          // rarity, plus a 10% chance of one Digger at the same rarity.
          // An Ultra mound is the small elite colony: 1 Ultra Overmind,
          // 4 Ultra Soldiers, 3 Ultra Workers and 2 Ultra Babies.
          const bool ultra_mound = e.rarity == world::Rarity::ultra;
          overmind_group(world::Mob::termite_overmind, 1, e.rarity);
          group(world::Mob::termite_soldier, ultra_mound ? 4 : 26, mob_rarity);
          group(world::Mob::termite_worker, ultra_mound ? 3 : 8, mob_rarity);
          group(world::Mob::termite_baby, ultra_mound ? 2 : 5, mob_rarity);
          // ~10% of mounds also get one Digger, keyed off the entity slot. The
          // Digger is a friendly mob (aggro: ally) players cannot damage and that
          // lives ~3 minutes; spawn it as ambience but do NOT add it to the colony
          // list, or a surviving Digger keeps any_alive true forever and blocks the
          // post-clear return.
          if ((e.id.slot % 10) == 0) {
            ++filled;
            arena->spawn_mob_from_catalog(world::Mob::digger, mob_rarity, colony_point());
          }
          const auto overmind = stocked.colony.empty() ? core::EntityId{}
                                                       : stocked.colony.front();
          const auto* overmind_profile = arena->profile(overmind);
          const auto* overmind_body = arena->bodies().find(overmind);
          mound_log("stock key=" + key + " map=" + arena_map + " rarity=" +
                    std::to_string(static_cast<int>(e.rarity)) + " mobs=" +
                    std::to_string(stocked.colony.size()) + " overmind=" +
                    std::to_string(overmind_profile ? static_cast<int>(overmind_profile->mob) : -1) +
                    " overmind_rarity=" +
                    std::to_string(overmind_profile ? static_cast<int>(overmind_profile->rarity) : -1) +
                    " overmind_radius=" +
                    std::to_string(overmind_profile ? static_cast<int>(overmind_profile->radius) : -1) +
                    " overmind_at=" +
                    (overmind_body ? std::to_string(static_cast<int>(overmind_body->position.x)) + "," +
                                         std::to_string(static_cast<int>(overmind_body->position.y))
                                   : std::string("none")));
          mound_arenas_.emplace(key, std::move(stocked));
        }
        // Return the guest just outside the entrance trigger, never on it.
        const auto offset = body->position - e.position;
        const double length = offset.length();
        const core::Vec2 outward =
            length > 1e-6 ? offset * (1.0 / length) : core::Vec2{1.0, 0.0};
        auto exit_point = e.position + outward * (e.radius + 150.0);
        if (instance->map().blocked(exit_point, 25)) {
          exit_point = body->position;
        }
        mound_arenas_.at(key).guests[account] = {instance->map().map_id(), exit_point};
        mound_exits_[account] = {instance->map().map_id(), exit_point};
        mound_log("entry account=" + std::to_string(account.value()) + " key=" + key +
                  " distance=" + std::to_string(static_cast<int>(entrance_distance)) +
                  " radius=" + std::to_string(static_cast<int>(e.radius)));
        entries.push_back({account, player.controller, player.life,
                           "mound:" + key + "|" + arena_map, arena});
        break;
      }
    }
  }
  for (const auto& en : entries) {
    const auto result = transfer(en.account, en.connection, en.life, en.destination, "", "");
    if (result.phase == TransferPhase::active) {
      // The entry operation must be closed here. While it stayed active, every
      // later transfer (death return, close button) was rejected as
      // "transfer-pending" and the client was left on a black screen.
      if (en.arena != nullptr) {
        confirm_projection(en.account, *en.arena);
        // Entering a room must not be an instant death: give the guest a short
        // spawn protection while the termites are already awake.
        if (const auto* record = en.arena->players().find_account(en.account)) {
          en.arena->grant_invulnerability(record->life, 5.0);
          // Land on a random safe spot instead of the fixed spawn point, which
          // can sit under a termite. A candidate must be inside the playable
          // region, clear of walls and at least 260 px away from every body.
          const auto& region = en.arena->map().playable_region();
          const auto origin = en.arena->spawn_point();
          std::uint64_t random = 0x2545F4914F6CDD1Dull ^
                                 (static_cast<std::uint64_t>(en.account.value()) *
                                  0x9E3779B97F4A7C15ull) ^
                                 (static_cast<std::uint64_t>(en.arena->elapsed() * 1000.0));
          const auto unit = [&]() {
            random ^= random << 13;
            random ^= random >> 7;
            random ^= random << 17;
            return static_cast<double>(random >> 11) * (1.0 / 9007199254740992.0);
          };
          core::Vec2 landing = origin;
          for (int attempt = 0; attempt < 128; ++attempt) {
            const double angle = 6.283185307179586 * unit();
            const double radius = 120.0 + 900.0 * unit();
            const core::Vec2 candidate{origin.x + std::cos(angle) * radius,
                                       origin.y + std::sin(angle) * radius};
            if (candidate.x < region.min_x + 80.0 || candidate.x > region.max_x - 80.0 ||
                candidate.y < region.min_y + 80.0 || candidate.y > region.max_y - 80.0) {
              continue;
            }
            if (en.arena->map().blocked(candidate, 48.0)) continue;
            bool crowded = false;
            en.arena->bodies().for_each([&](const sim::Body& body) {
              if (!body.alive) return;
              if ((body.position - candidate).length() < 260.0) crowded = true;
            });
            if (crowded) continue;
            landing = candidate;
            break;
          }
          if (auto* body = en.arena->bodies().find(record->body)) {
            body->position = landing;
          }
          if (auto* profile = en.arena->profile(record->body)) {
            profile->previous_position = landing;
          }
        }
      }
    } else if (result.phase == TransferPhase::rejected) {
      mound_log("transfer account=" + std::to_string(en.account.value()) + " destination=" +
                en.destination + " phase=" + std::to_string(static_cast<int>(result.phase)) +
                " reason=" + result.reason);
    }
  }
  // Forget guests whose record is no longer inside the room (death, quit,
  // disconnect) so a room can be freed and never returns an absent player.
  for (auto& [key, stocked] : mound_arenas_) {
    auto* arena = find_mound_world(key);
    if (arena == nullptr) continue;
    std::erase_if(stocked.guests, [&](const auto& guest) {
      // A transfer is asynchronous: the guest is still standing in the overworld
      // for a tick or two. Forgetting him here empty the room, deleted the arena
      // and cancelled the very transfer that was carrying him in, so the mound
      // could never be entered.
      for (const auto& [op_id, op] : operations_) {
        (void)op_id;
        if (op.account == guest.first && op.phase == TransferPhase::active) return false;
      }
      if (world_for(guest.first) != arena) return true;
      const auto* player = arena->players().find_account(guest.first);
      if (player != nullptr && player->phase != sim::PlayerPhase::alive) {
        mound_dead_.insert(guest.first);
      }
      return player == nullptr || player->phase == sim::PlayerPhase::departed;
    });
    if (!stocked.guests.empty()) {
      stocked.expires_at = std::max(stocked.expires_at, arena->elapsed() + 600.0);
    }
  }
  // Continue after death is handled by the session leave path: the room hands its
  // dead guest to the overworld with a normal transfer, so the router must not
  // move anyone on its own. Only forget accounts that already left a room.
  std::erase_if(mound_dead_, [&](const core::AccountId account) {
    const auto* owner = world_for(account);
    for (const auto& [key, stocked] : mound_arenas_) {
      (void)stocked;
      if (find_mound_world(key) == owner) return false;
    }
    return true;
  });
  // Release: colony wiped out or the 10-minute timer expired -> send guests home.
  for (auto it = mound_arenas_.begin(); it != mound_arenas_.end();) {
    auto* arena = find_mound_world(it->first);
    if (!arena) {
      it = mound_arenas_.erase(it);
      continue;
    }
    // A room lives its full 10 minutes even with nobody inside: its timer and
    // its termites keep running, and the mound stays on the overworld map.
    // A dead termite is erased from the store, so a missing body means "dead".
    bool any_alive = false;
    int alive = 0;
    for (const auto tid : it->second.colony) {
      if (const auto* body = arena->bodies().find(tid); body && body->alive) {
        any_alive = true;
        ++alive;
      }
    }
    if (alive != it->second.logged_alive) {
      std::string gone;
      for (std::size_t i = 0; i < it->second.colony.size() &&
                             i < it->second.colonists.size(); ++i) {
        const auto* body = arena->bodies().find(it->second.colony[i]);
        if (body != nullptr && body->alive) continue;
        const auto* profile = arena->profile(it->second.colony[i]);
        gone += " " + std::to_string(static_cast<int>(it->second.colonists[i].first)) + "@" +
                std::to_string(static_cast<int>(it->second.colonists[i].second)) +
                (profile == nullptr ? std::string("(erased)") : std::string());
      }
      it->second.logged_alive = alive;
      mound_log("colony key=" + it->first + " alive=" + std::to_string(alive) +
                " elapsed=" + std::to_string(static_cast<int>(arena->elapsed())) +
                " cleared_at=" + std::to_string(static_cast<int>(it->second.cleared_at)) +
                " dead=" + gone);
    }
    const bool expired = arena->elapsed() >= it->second.expires_at;
    const bool cleared = !any_alive;
    if (!cleared && !expired) {
      ++it;
      continue;
    }
    // A cleared room keeps everyone inside for two more seconds. The last mob
    // must be seen dying before the exit, and players need a moment to take what
    // it dropped.
    if (cleared && it->second.cleared_at <= 0.0) {
      it->second.cleared_at = arena->elapsed();
      ++it;
      continue;
    }
    if (cleared && arena->elapsed() - it->second.cleared_at < 2.0) {
      ++it;
      continue;
    }
    mound_log("release key=" + it->first + " cleared=" + std::to_string(cleared ? 1 : 0) +
              " guests=" + std::to_string(it->second.guests.size()) + " alive=" +
              std::to_string(alive));
    // Return every guest to the exact spot they entered from (the mound's location
    // in the overworld). On a clear, the mound pays its own drops there, one
    // private pile per guest who took part in clearing it: Relic (Unusual+ only),
    // Soil and Rubber. On expiry there is no reward.
    // A cleared mound is defeated: it dies through the normal death path, so its
    // exported loot table, defeat credit and XP apply, and the same mound can
    // never be entered twice. An expired mound self-destructs without loot or
    // XP and pushes its surviving colony out next to it.
    world::WorldInstance* mound_world =
        it->second.guests.empty() ? find_world(it->second.home_map)
                                  : find_world(it->second.guests.begin()->second.first);
    if (mound_world != nullptr && it->second.mound.valid()) {
      if (cleared) {
        std::vector<core::AccountId> credits;
        credits.reserve(it->second.guests.size());
        for (const auto& [account, ret] : it->second.guests) {
          (void)ret;
          credits.push_back(account);
        }
        mound_world->defeat_mob(it->second.mound, credits, "mound-cleared");
        mound_log("mound-defeated key=" + it->first + " guests=" +
                  std::to_string(credits.size()) + " rarity=" +
                  std::to_string(static_cast<int>(it->second.rarity)));
      } else {
        for (std::size_t i = 0; i < it->second.colony.size() &&
                               i < it->second.colonists.size(); ++i) {
          const auto* body = arena->bodies().find(it->second.colony[i]);
          if (body == nullptr || !body->alive) continue;
          const double angle = static_cast<double>(i) * 2.399963;
          const double ring = 60.0 + 40.0 * static_cast<double>(i % 3);
          const core::Vec2 spot{it->second.mound_position.x + std::cos(angle) * ring,
                                it->second.mound_position.y + std::sin(angle) * ring};
          try {
            mound_world->spawn_mob_from_catalog(it->second.colonists[i].first,
                                                it->second.colonists[i].second, spot);
          } catch (const std::exception&) {
            // A blocked spot keeps the mob inside the destroyed room instead.
          }
        }
        mound_world->erase_entity(it->second.mound);
        mound_log("mound-expired key=" + it->first);
      }
    }
    for (const auto& [account, ret] : it->second.guests) {
      const std::string& home_map = ret.first;
      const core::Vec2 home_pos = ret.second;
      auto* home = find_world(home_map);
      for (const auto& [acct, player] : arena->players().records()) {
        if (acct != account || player.phase == sim::PlayerPhase::departed) continue;
        transfer(account, player.controller, player.life, home_map, "", "");
        mound_exits_.erase(account);
        if (home == nullptr) continue;
        mound_cooldown_[account] = {home_map, home->elapsed() + 3.0};
        if (const auto* hp = home->players().find_account(account)) {
          if (auto* hbody = home->bodies().find(hp->body)) {
            hbody->position = home_pos;
            if (auto* hprof = home->profile(hp->body)) hprof->previous_position = home_pos;
          }
        }
        break;
      }
    }
    const std::string freed = it->first;
    const bool had_guests = !it->second.guests.empty();
    it = mound_arenas_.erase(it);
    if (!had_guests) {
      owned_mounds_.erase(freed);
      mound_worlds_.erase(freed);
    }
  }
}
void WorldRouter::set_loot_multiplier(int mult) {
  loot_multiplier_ = std::clamp(mult, 1, 64);
  for (auto& [name, instance] : worlds_) {
    (void)name;
    instance->set_loot_multiplier(loot_multiplier_);
  }
}
void WorldRouter::set_xp_multiplier(int mult) {
  xp_multiplier_ = std::clamp(mult, 1, 64);
  for (auto& [name, instance] : worlds_) {
    (void)name;
    instance->set_xp_multiplier(xp_multiplier_);
  }
}
void WorldRouter::set_drop_mode(int mode) {
  drop_mode_ = mode == 2 ? 2 : 1;
  for (auto& [name, instance] : worlds_) {
    (void)name;
    instance->set_drop_mode(drop_mode_);
  }
}
world::WorldInstance* WorldRouter::world_for(core::AccountId account) const {
  const auto found = owners_.find(account);
  return found == owners_.end() ? &primary_ : found->second;
}
void WorldRouter::remember(core::AccountId account, world::WorldInstance& world) {
  owners_[account] = &world;
}
bool WorldRouter::restore_map(core::AccountId account, const std::string& map) {
  if (owners_.contains(account)) {
    // A guest that left a room is still owned by it while the menu shows. A new
    // run must never restore a room map: the next "Play" starts on the
    // overworld checkpoint instead.
    auto* owner = world_for(account);
    if (owner != nullptr && owner->map().map_id().rfind("ant_hole", 0) == 0) {
      owner->expire_account(account);
      auto* home = ensure_world("jungle");
      if (home == nullptr) {
        return false;
      }
      owners_[account] = home;
      mound_reentry_.erase(account);
      mound_dead_.erase(account);
      mound_exits_.erase(account);
    }
    return true;
  }
  // A Termite Mound arena is a private room. A progress row that still names one
  // (for example a restart while the player was inside) must restore the player
  // to the overworld, never into a fresh room without an exit.
  std::string restored = map;
  if (restored.rfind("ant_hole", 0) == 0) {
    restored = "jungle";
  }
  auto* destination = ensure_world(restored);
  if (!destination) {
    return false;
  }
  remember(account, *destination);
  return true;
}
bool WorldRouter::select_start_map(core::AccountId account, const std::string& map) {
  auto* destination = ensure_world(map);
  if (!destination) return false;
  auto* source = world_for(account);
  // A committed transfer already moved ownership. Abandoning that run from
  // home closes its projection wait so a future run can use portals again.
  confirm_projection(account, *source);
  if (source != destination) {
    // A fresh document can reach the home page while its previous document's
    // player still exists. Release that life before another Ready can join.
    source->expire_account(account);
    remember(account, *destination);
    warp_armed_[account] = false;
    warp_lives_.erase(account);
    warp_ingress_.erase(account);
  }
  return true;
}
std::optional<core::Vec2> WorldRouter::safe_point(const world::GardenMap& map, core::Vec2 origin) {
  if (!map.blocked(origin, 25)) {
    return origin;
  }
  constexpr double tau = 6.28318530717958647692;
  for (int ring = 1; ring <= 24; ++ring) {
    for (int angle = 0; angle < 32; ++angle) {
      const auto candidate =
          origin +
          core::Vec2{std::cos(tau * angle / 32), std::sin(tau * angle / 32)} * (ring * 32.0);
      if (!map.blocked(candidate, 25)) {
        return candidate;
      }
    }
  }
  return std::nullopt;
}
TransferOperation WorldRouter::transfer(core::AccountId account, core::ConnectionId connection,
                                        core::LifeId expected_life, std::string destination,
                                        std::string destination_point, std::string key,
                                        bool allow_dead) {
  if (key.empty()) {
    key = "transfer-" + std::to_string(next_operation_++);
  }
  if (key.size() > 128 || destination.size() > 64 || destination_point.size() > 128) {
    throw std::invalid_argument("Unbounded transfer identity");
  }
  const auto identity = std::make_pair(account, key);
  if (const auto previous = operations_.find(identity); previous != operations_.end()) {
    auto result = previous->second;
    result.replayed = true;
    if (result.destination != destination || result.destination_point != destination_point) {
      result.phase = TransferPhase::rejected;
      result.reason = "operation-conflict";
    }
    return result;
  }
  auto* source = world_for(account);
  TransferOperation result{key,     source->map().map_id(), destination, destination_point, "",
                           account, expected_life};
  const auto reject = [&](std::string reason) {
    std::printf("[warpxfer] account=%llu dest=%s point=%s reason=%s\n",
                (unsigned long long)account.value(), destination.c_str(),
                destination_point.c_str(), reason.c_str());
    std::fflush(stdout);
    result.phase = TransferPhase::rejected;
    result.reason = std::move(reason);
    operations_.emplace(identity, result);
    return result;
  };
  // Bound the audit table without forgetting old idempotency keys and allowing
  // an expired key to become a new mutation. Capacity is an explicit rejection.
  if (operations_.size() >= 16384) {
    result.phase = TransferPhase::rejected;
    result.reason = "transfer-capacity";
    return result;
  }
  auto snapshot = source->transfer_snapshot(account);
  if (!snapshot || snapshot->life != expected_life || snapshot->connection != connection) {
    // A flower that died inside a room still has to leave it on Continue, so the
    // room may hand over its corpse with full health for the destination.
    if (!allow_dead) {
      return reject("stale-life-or-controller");
    }
    snapshot = source->transfer_snapshot_any(account);
    if (!snapshot || snapshot->life != expected_life || snapshot->connection != connection) {
      return reject("stale-life-or-controller");
    }
  }
  result.source_position = snapshot->position;
  for (const auto& warp : source->map().warps()) {
    if (warp.kind == "warp" && warp.map == destination &&
        warp.warp_point == destination_point && warp.contains(snapshot->position)) {
      result.source_portal = warp.position;
      break;
    }
  }
  for (const auto& [operation_id, operation] : operations_) {
    (void)operation_id;
    if (operation.account == account && operation.phase == TransferPhase::active) {
      return reject("transfer-pending");
    }
  }
  auto* target = ensure_world(destination);
  if (!target || target == source) {
    return reject("destination-unavailable");
  }
  result.destination_map = target->map().map_id();
  auto origin = target->spawn_point();
  if (!destination_point.empty()) {
    const auto& warps = target->map().warps();
    const auto found = std::find_if(warps.begin(), warps.end(), [&](const auto& warp) {
      return warp.name == destination_point;
    });
    if (found == warps.end()) {
      return reject("destination-point-missing");
    }
    origin = found->position;
  }
  const auto map_point = safe_point(target->map(), origin);
  const auto reserved =
      map_point ? target->available_transfer_point(account, *map_point) : std::nullopt;
  if (!reserved) {
    return reject("destination-blocked");
  }
  result.phase = TransferPhase::reserved;
  if (!source->detach_transfer(account, expected_life)) {
    return reject("source-changed");
  }
  result.phase = TransferPhase::detached;
  if (!target->accept_transfer(*snapshot, *reserved)) {
    const auto fallback = source->available_transfer_point(account, snapshot->position);
    if (!fallback || !source->accept_transfer(*snapshot, *fallback)) {
      throw std::runtime_error("Transfer rollback could not restore the reserved source");
    }
    result.phase = TransferPhase::rolled_back;
    result.reason = "destination-refused";
    std::printf("[warpxfer] account=%llu dest=%s point=%s reason=destination-refused\n",
                (unsigned long long)account.value(), destination.c_str(),
                destination_point.c_str());
    std::fflush(stdout);
    operations_.emplace(identity, result);
    return result;
  }
  result.phase = TransferPhase::active;
  std::printf("[warpxfer] account=%llu dest=%s point=%s COMMITTED\n",
              (unsigned long long)account.value(), destination.c_str(),
              destination_point.c_str());
  std::fflush(stdout);
  owners_[account] = target;
  warp_armed_[account] = false;
  result.destination_life = target->players().find_account(account)->life;
  warp_lives_[account] = result.destination_life;
  operations_.emplace(identity, result);
  return result;
}
void WorldRouter::confirm_projection(core::AccountId account,
                                     const world::WorldInstance& destination) {
  if (world_for(account) != &destination) {
    return;
  }
  for (auto& [identity, operation] : operations_) {
    (void)identity;
    if (operation.account == account &&
        operation.destination_map == destination.map().map_id() &&
        operation.phase == TransferPhase::active) {
      operation.phase = TransferPhase::completed;
    }
  }
}
void WorldRouter::mound_debug(const std::string& text) { mound_log(text); }
world::WorldInstance* WorldRouter::abandon_mound(core::AccountId account) {
  auto* source = world_for(account);
  std::string home_map;
  for (auto& [key, stocked] : mound_arenas_) {
    auto* arena = find_mound_world(key);
    if (arena == nullptr || arena != source) continue;
    if (const auto guest = stocked.guests.find(account); guest != stocked.guests.end()) {
      home_map = guest->second.first;
      stocked.guests.erase(guest);
    }
    arena->expire_account(account);
    mound_exits_.erase(account);
    break;
  }
  mound_reentry_.erase(account);
  mound_dead_.erase(account);
  if (home_map.empty()) {
    home_map = "jungle";
  }
  auto* home = find_world(home_map);
  if (home == nullptr) {
    home = ensure_world(home_map);
  }
  if (home != nullptr) {
    owners_[account] = home;
  }
  return home;
}
void WorldRouter::arm_mound_reentry(core::AccountId account) {
  const auto* owner = world_for(account);
  if (owner == nullptr) {
    return;
  }
  mound_reentry_[account] = owner->map().map_id();
}
std::optional<WorldRouter::MoundExit> WorldRouter::mound_exit_hint(
    core::AccountId account) const {
  const auto found = mound_exits_.find(account);
  if (found == mound_exits_.end()) {
    return std::nullopt;
  }
  auto* home = find_world(found->second.first);
  if (home == nullptr) {
    return std::nullopt;
  }
  return MoundExit{home, found->second.second};
}
std::optional<WorldRouter::MoundExit> WorldRouter::leave_mound(core::AccountId account) {
  const auto remembered = mound_exits_.find(account);
  auto* current = world_for(account);
  if (current == nullptr) {
    return std::nullopt;
  }
  for (auto it = mound_arenas_.begin(); it != mound_arenas_.end(); ++it) {
    auto* arena = find_mound_world(it->first);
    if (arena != current) {
      continue;
    }
    const auto guest = it->second.guests.find(account);
    if (guest == it->second.guests.end()) {
      return std::nullopt;
    }
    const std::string home_map = guest->second.first;
    core::Vec2 home_position = guest->second.second;
    // A flower that died inside the room respawns at the map checkpoint, not at
    // the mound it entered from.
    if (auto* home_world = find_world(home_map); home_world != nullptr) {
      if (const auto* record = current->players().find_account(account);
          record == nullptr || record->phase != sim::PlayerPhase::alive) {
        home_position = home_world->spawn_point();
      }
    }
    it->second.guests.erase(guest);
    const bool empty = it->second.guests.empty();
    const std::string key = it->first;
    auto* home = find_world(home_map);
    if (home != nullptr) {
      owners_[account] = home;
    }
    warp_armed_[account] = false;
    if (home != nullptr) {
      mound_cooldown_[account] = {home_map, home->elapsed() + 3.0};
    }
    // The entry operation cannot be confirmed by an arena map id; close it here.
    for (auto& [identity, operation] : operations_) {
      (void)identity;
      if (operation.account == account && operation.phase == TransferPhase::active) {
        operation.phase = TransferPhase::completed;
      }
    }
    current->enqueue_expire(account);
    // The room outlives its last guest: the colony stays exactly as it was,
    // frozen between ticks, until the 10-minute timer frees it. Deleting it here
    // respawned every killed termite on the next visit.
    (void)empty;
    if (home == nullptr) {
      return std::nullopt;
    }
    mound_exits_.erase(account);
    return MoundExit{home, home_position};
  }
  if (remembered != mound_exits_.end()) {
    // The room is already gone (for example the guest died and it was freed).
    // Return the remembered overworld spot so the client loads a real map.
    auto* home = find_world(remembered->second.first);
    const auto position = remembered->second.second;
    mound_exits_.erase(remembered);
    if (home == nullptr) {
      return std::nullopt;
    }
    owners_[account] = home;
    warp_armed_[account] = false;
    return MoundExit{home, position};
  }
  return std::nullopt;
}
void WorldRouter::step(double dt) {
  // Only advance worlds that currently hold a player. Empty worlds are frozen
  // to save CPU: previously every loaded world ran full mob AI, collisions and
  // ecology each tick, so after visiting several maps the busy ones (e.g. Ant
  // Hell) slowed down. A frozen world resumes the instant a player arrives.
  for (const auto& [name, instance] : worlds_) {
    (void)name;
    // A world ticks if it holds a live player OR has a join still queued.
    // The queued-join case is essential: a joining/rejoining player has no
    // record yet, and the record is only created inside step() — freezing the
    // world here would deadlock the join forever.
    bool occupied = instance->has_pending_joins();
    if (!occupied) {
      for (const auto& [account, player] : instance->players().records()) {
        // Departed (disconnected) players no longer hold the world; a world
        // with only departed records must freeze too.
        if (player.phase == sim::PlayerPhase::departed) continue;
        if (world_for(account) == instance) {
          occupied = true;
          break;
        }
      }
    }
    if (!occupied) continue;
    instance->step(dt);
  }
  // Per-mound arena instances tick the same way (mob AI, combat, ecology) so a
  // Termite Mound room runs its termites while players are inside. They have no
  // warps, so the warp-trigger pass below never touches them.
  for (const auto& [name, instance] : mound_worlds_) {
    (void)name;
    // A Termite Mound room is an instance with its own timer: it runs from the
    // moment it is stocked, even while empty, until it expires.
    instance->step(dt);
  }
  struct Trigger {
    core::AccountId account;
    core::ConnectionId connection;
    core::LifeId life;
    std::string map, point;
  };
  std::vector<Trigger> triggers;
  for (const auto& [name, instance] : worlds_) {
    (void)name;
    for (const auto& [account, player] : instance->players().records()) {
      // Departed records remain in old instances. They must not cancel the
      // active instance's entrance timer when those maps advance together.
      if (world_for(account) != instance) continue;
      auto* profile = instance->profile(player.body);
      if (profile) {
        profile->portal_charging = false;
        profile->portal_center.reset();
      }
      if (player.phase != sim::PlayerPhase::alive || !player.controller.valid()) {
        warp_ingress_.erase(account);
        continue;
      }
      owners_[account] = instance;
      if (warp_lives_[account] != player.life) {
        warp_lives_[account] = player.life;
        warp_armed_[account] = false;
        warp_ingress_.erase(account);
      }
      const auto* body = std::as_const(*instance).bodies().find(player.body);
      if (!body) {
        warp_ingress_.erase(account);
        continue;
      }
      const world::MapWarp* entered{};
      for (const auto& warp : instance->map().warps()) {
        if (warp.kind == "warp" && !warp.map.empty() && warp.contains(body->position)) {
          entered = &warp;
          break;
        }
      }
      {
        static std::map<core::AccountId, double> last_log;
        const double now = instance->elapsed();
        auto& prev = last_log[account];
        if (now - prev >= 1.0) {
          prev = now;
          std::printf("[warpdbg] acct=%llu map=%s pos=(%.0f,%.0f) entered=%s armed=%d ingress=%d\n",
                      (unsigned long long)account.value(), instance->map().map_id().c_str(),
                      body->position.x, body->position.y,
                      entered ? entered->name.c_str() : "-",
                      (int)warp_armed_[account], (int)warp_ingress_.count(account));
          std::fflush(stdout);
        }
      }
      if (!entered) {
        warp_armed_[account] = true;
        warp_ingress_.erase(account);
        continue;
      }
      if (!warp_armed_[account]) {
        warp_ingress_.erase(account);
        continue;
      }
      // Sewers t3755198..5203 and Battery t4054988..5074 show bit32
      // clearing when the flower leaves the entrance, then starting afresh.
      // Keep movement and source authority live throughout this charge.
      const auto ingress = warp_ingress_.try_emplace(
          account, WarpIngress{player.life, entered->id, instance->elapsed()}).first;
      if (ingress->second.life != player.life || ingress->second.portal != entered->id) {
        ingress->second = {player.life, entered->id, instance->elapsed()};
      }
      if (profile) {
        profile->portal_charging = true;
        profile->portal_center = entered->position;
      }
      if (instance->elapsed() - ingress->second.started + 1e-9 < 1.0) {
        continue;
      }
      triggers.push_back(
          {account, player.controller, player.life, entered->map, entered->warp_point});
    }
  }
  for (const auto& trigger : triggers) {
    const auto operation = transfer(
        trigger.account, trigger.connection, trigger.life, trigger.map, trigger.point);
    if (operation.committed()) {
      // Session projection must start departure now, without replaying another
      // second of spin after the source's authoritative charge has finished.
      operations_.at({trigger.account, operation.key}).source_spin_completed = true;
    }
    warp_ingress_.erase(trigger.account);
    warp_armed_[trigger.account] = false;
  }
  // Termite Mound arenas are driven here, after the worlds and warp triggers have
  // advanced, so entry sees fresh positions and a player who just warped is not
  // re-scanned. Safe to run every tick; it is a no-op when no mound is entered.
  // The ant_hole arena kinds are now wired into map_resource_kind, so entry
  // projects cleanly (no ProtocolError / soft-lock).
  update_termite_mounds();
}
bool WorldRouter::position_at_warp(core::AccountId account, std::uint32_t object_id) {
  auto* source = world_for(account);
  const auto* player = source->players().find_account(account);
  if (!player || player->phase != sim::PlayerPhase::alive) {
    return false;
  }
  for (const auto& warp : source->map().warps()) {
    if (!warp.id.ends_with("/" + std::to_string(object_id)) || warp.kind != "warp") {
      continue;
    }
    if (source->map().blocked(warp.position, 25)) {
      return false;
    }
    auto* body = source->bodies().find(player->body);
    if (!body) {
      return false;
    }
    body->position = warp.position;
    // This development fixture isolates trigger coverage from the unrelated
    // ecology/contact phase that runs before routing. Use the existing spawn
    // protection duration; production movement never calls this helper.
    if (auto* profile = source->profile(player->body)) {
      profile->previous_position = warp.position;
      profile->status.invulnerable_until =
          std::max(profile->status.invulnerable_until,
                   source->elapsed() + source->combat_rules().respawn_protection);
    }
    warp_lives_[account] = player->life;
    warp_armed_[account] = true;
    warp_ingress_.erase(account);
    return true;
  }
  return false;
}
}  // namespace florr::app
