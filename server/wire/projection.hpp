#pragma once

#include "core/math.hpp"
#include "entity_record.hpp"
#include "protocol.hpp"
#include "writer.hpp"

#include <array>
#include <cmath>
#include <cstdint>
#include <limits>
#include <map>
#include <span>
#include <stdexcept>
#include <string>
#include <vector>

namespace florr::wire {

// The selected build's original world reader consumes this authoritative projection;
// none of these helpers writes browser memory or invokes a client UI handler.
struct BasicEntity {
  std::uint32_t handle{};
  float x{}, y{}, radius{25};
  std::uint16_t angle{};  // one revolution is 65535, not an IEEE double.
  std::string name;
  std::uint32_t flags{};
  // Name-tag metadata (field 59). The client reads this to render the level /
  // rarity extras under a player's name; empty falls back to the client default
  // (which is why remote players used to all show "Ур. 1" / Common).
  std::string name_metadata;
};

inline void check_projection_entity(const BasicEntity& entity) {
  if (!entity.handle || !std::isfinite(entity.x) || !std::isfinite(entity.y) ||
      !std::isfinite(entity.radius) || entity.radius <= 0 || entity.name.size() > 96) {
    throw std::runtime_error("Invalid basic entity projection");
  }
}


// Full radius creation initializes the previous radius to its target. Creating it
// through the sparse radius field instead interpolates from zero and can give
// the native renderer a negative inner arc radius on the first rendered frame.
// Build metadata controls component and member order in full_geometry_entity;
// BasicEntity always uses normal (x, y) coordinates.
// Add other presentation components through sparse fields. Other components' full
// schemas remain unsupported until the original reader verifies their bytes.
inline std::vector<std::uint8_t> full_transform_entity(const BasicEntity& entity,
                                                       std::uint32_t parent_handle = 0,
                                                       bool arriving = false) {
  check_projection_entity(entity);
  return full_geometry_entity(entity.handle,
      {0, entity.radius, parent_handle, entity.y, entity.angle, entity.x}, arriving);
}

// Target Dummy stats marker. The original component installer (f2372, tag and
// mask paths alike) calls f2288 for component 19, which allocates the
// per-entity Last/Total/DPS record (first/last/total f64 at +16/+24/+32 plus
// cached strings) and sets the view's stats flag. Without this tag the client
// never creates the record and ignores combat_number damage for the entity,
// so no panel is drawn. Component 19 carries no payload of its own; the
// geometry blob still belongs to components 4 (radius) and 7 (transform).
// Client-side proof: docs/protocol/target-dummy-stats-client-analysis.md.
inline constexpr std::array<std::uint32_t, 3> marker_components{
    protocol::entity_component::radius, protocol::entity_component::transform,
    protocol::entity_component::marker};

inline std::vector<std::uint8_t> full_transform_marker_entity(const BasicEntity& entity,
                                                              std::uint32_t parent_handle = 0,
                                                              bool arriving = false) {
  check_projection_entity(entity);
  Writer writer;
  writer.u32(entity.handle)
      .u8(protocol::entity_header::xor_mask ^ protocol::entity_header::full ^
          (arriving ? protocol::entity_header::arriving : 0u));
  projection_tags(writer, marker_components);
  write_full_geometry(writer, {0, entity.radius, parent_handle, entity.y, entity.angle, entity.x});
  return writer.bytes;
}

// The region component is required by the original world renderer.
// Sparse map_resource reads resource kind (u16 carried as varuint), then
// seed (u32 varuint). The current-build name table maps Garden to kind 1.
// The original resource loader lazily loads its embedded map and tiles from this pair.
inline std::vector<std::uint8_t> map_region_delta(std::uint32_t handle, std::uint16_t kind,
                                                  std::uint32_t seed = 1) {
  if (!handle) throw std::runtime_error("Invalid region projection");
  return SparseEntity(handle)
      .field(protocol::entity_field::map_resource, [kind, seed](Writer& writer) {
        writer.varuint(kind).varuint(seed);
      }).finish();
}

inline std::vector<std::uint8_t> garden_region_delta(std::uint32_t handle, std::uint32_t seed = 1) {
  return map_region_delta(handle, 1, seed);
}

// The world reader's clock fields install the native world singleton. Monotonic milliseconds
// drive Target Dummy DPS, and Unix seconds drive map eligibility deadlines.
// The original home button also requires this component.
// Direct field46/48 consumers: reference/8dc46ade/evidence/runtime/clock-audit.json.
// Daily-challenge deadline (field 43, f64 unix seconds, written by the original reader to
// renderer owner+88 and read by the DailyChallenge/TimeLeft header f2109 against the
// field 92 clock). Not yet in protocol/builds/52618cae.json, so it is declared here.
inline constexpr std::uint32_t challenge_reset_field = 43U;
// Daily-challenge cards (field 42). The original reader takes four varuints into
// renderer owner+84..+87. The four daily cards in 52618cae decode to those four
// bytes; a probe decides whether they are mob ids or star rewards.
inline constexpr std::uint32_t challenge_cards_field = 42U;
inline constexpr std::size_t challenge_card_count = 4;

inline std::vector<std::uint8_t> world_time_delta(std::uint32_t handle,
                                                 double monotonic_milliseconds,
                                                 double unix_seconds,
                                                 double challenge_reset_seconds = 0,
                                                 std::span<const std::uint8_t> challenge_cards = {}) {
  if (!handle || !std::isfinite(monotonic_milliseconds) || monotonic_milliseconds < 0 ||
      !std::isfinite(unix_seconds) || unix_seconds < 0 || !std::isfinite(challenge_reset_seconds) ||
      challenge_reset_seconds < 0) {
    throw std::runtime_error("Invalid world time projection");
  }
  SparseEntity entity(handle);
  entity.f64(protocol::entity_field::unix_seconds, unix_seconds)
      .f64(protocol::entity_field::monotonic_milliseconds, monotonic_milliseconds);
  if (challenge_reset_seconds > 0) {
    entity.f64(challenge_reset_field, challenge_reset_seconds);
  }
  if (challenge_cards.size() == challenge_card_count) {
    entity.field(challenge_cards_field, [challenge_cards](Writer& writer) {
      for (const auto value : challenge_cards) writer.varuint(value);
    });
  }
  return entity.finish();
}

// Development-only runtime overrides for maps absent from the frozen client's
// resource table (for example the Termite Mound arenas ant_hole1..5). The
// production host links dev_routes_disabled and never populates this, so it
// stays empty there and behavior is unchanged.
inline std::map<std::string, std::uint16_t>& map_kind_overrides() {
  static std::map<std::string, std::uint16_t> overrides;
  return overrides;
}

// Original resource names, retained in projection-fields.json.
inline std::uint16_t map_resource_kind(std::string_view name) {
  {
    const auto& overrides = map_kind_overrides();
    const auto found = overrides.find(std::string(name));
    if (found != overrides.end()) {
      return found->second;
    }
  }
  if (name == "training_grounds") {
    return 0;
  }
  if (name == "garden") {
    return 1;
  }
  if (name == "desert") {
    return 2;
  }
  if (name == "ocean") {
    return 3;
  }
  if (name == "jungle") {
    return 4;
  }
  if (name == "ant_hell") {
    return 7;
  }
  if (name == "sewers") {
    return 17;
  }
  if (name == "factory") {
    return 19;
  }
  // Termite Mound arenas (ant_hole1..5). Kinds verified live against the frozen
  // client: 8 and 9 both render the 8704 arena (ant_hole1 and ant_hole2 carry
  // identical collision), and 10/11/12 render the progressively smaller
  // 5120/3584/3072 arenas. Without these the arena projection threw and the
  // client showed a ProtocolError on entry.
  if (name == "ant_hole1") {
    return 8;
  }
  if (name == "ant_hole2") {
    return 9;
  }
  if (name == "ant_hole3") {
    return 10;
  }
  if (name == "ant_hole4") {
    return 11;
  }
  if (name == "ant_hole5") {
    return 12;
  }
  // Honey Garden biome: an unused client kind whose embedded map slot was
  // replaced in-place by honey_garden.tmj (tools/maps/patch_honey_wasm.mjs).
  if (name == "honey_garden") {
    return 5;
  }
  throw std::invalid_argument("Map resource is not enabled in this release");
}

inline std::vector<std::uint8_t> basic_appearance_delta(const BasicEntity& entity,
                                                        std::uint8_t render_layer = 0) {
  check_projection_entity(entity);
  // The original flower renderer requires normalized health and shield bytes.
  // The selected build maps the HUD display string and its metadata separately.
  return SparseEntity(entity.handle)
      .u8(protocol::entity_field::render_layer, render_layer)
      .u8(protocol::entity_field::render_flags, 0)
      .u8(protocol::entity_field::health, 255)
      .u8(protocol::entity_field::shield, 0)
      .varuint(protocol::entity_field::flower_flags, entity.flags)
      .cstring(protocol::entity_field::name, entity.name)
      .cstring(protocol::entity_field::name_metadata, entity.name_metadata).finish();
}

// Fields 4 and 5 stay unnamed in the frozen specification fragment: the
// recognizer never assigned them a name. The label builder f1247 reads them
// from the player component and draws the text and the colour above a flower,
// so their identity comes from that consumer. Both arrive as varuint members,
// and a sparse field installs its component on its own.
namespace player_label {
inline constexpr std::uint32_t level = 4U;
inline constexpr std::uint32_t rarity = 5U;
}  // namespace player_label

inline std::vector<std::uint8_t> player_label_delta(std::uint32_t handle,
                                                   std::uint32_t level,
                                                   std::uint8_t rarity) {
  if (!handle || level == 0 || level > 0xffff || rarity >= 10)
    throw std::runtime_error("Invalid player label projection");
  return SparseEntity(handle)
      .varuint(player_label::level, level)
      .varuint(player_label::rarity, rarity).finish();
}

// The flower_flags/gaze fields update the original flower state. Its renderer
// uses action flags (attack=1, defend=2), and converts gaze to radians using
// 2*pi/255, independently of body rotation. Effect tints use effect_flags.
inline std::vector<std::uint8_t> player_face_delta(std::uint32_t handle, bool attack, bool defend,
                                                   core::Vec2 facing,
                                                   std::uint32_t appearance_flags = 0) {
  if (!handle || !facing.finite()) {
    throw std::runtime_error("Invalid player face projection");
  }
  constexpr double tau = 6.28318530717958647692;
  const double turns = std::atan2(facing.y, facing.x) / tau;
  const auto gaze = static_cast<std::uint8_t>(std::round((turns - std::floor(turns)) * 255));
  return SparseEntity(handle)
      .varuint(protocol::entity_field::flower_flags,
               (appearance_flags & ~3u) | (attack ? 1u : 0u) | (defend ? 2u : 0u))
      .u8(protocol::entity_field::gaze, gaze).finish();
}

// The view component populates the world's view collection, one of the original
// client's loading requirements. view_follow resolves a full entity handle.
// Profile state and the other loading gates are satisfied by their own messages.
inline std::vector<std::uint8_t> view_delta(std::uint32_t handle, std::uint32_t follow_handle,
                                            std::uint8_t flags = 0, float zoom = 1) {
  if (!handle || !std::isfinite(zoom) || zoom <= 0) {
    throw std::runtime_error("Invalid view projection");
  }
  return SparseEntity(handle)
      .u8(protocol::entity_field::view_flags, flags)
      .u32(protocol::entity_field::view_follow, follow_handle)
      .f32(protocol::entity_field::view_zoom, zoom).finish();
}

// The renderer reads the independent interpolated camera center from view state.
// The followed handle alone does
// not move this camera; leaving these fields at zero keeps the player offscreen.
inline std::vector<std::uint8_t> camera_delta(std::uint32_t handle, float x, float y) {
  if (!handle || !std::isfinite(x) || !std::isfinite(y)) {
    throw std::runtime_error("Invalid camera projection");
  }
  return SparseEntity(handle).f32(protocol::entity_field::camera_x, x)
      .f32(protocol::entity_field::camera_y, y).finish();
}

// Sparse fields auto-install their owning component. An empty component stream
// preserves existing components; omitted fields preserve their previous value.
// Sparse position fields use normal (x, y) coordinates; see full_transform_entity
// for the recovered full-record order and its browser evidence.
inline std::vector<std::uint8_t> position_delta(const BasicEntity& entity) {
  check_projection_entity(entity);
  return SparseEntity(entity.handle)
      .f32(protocol::entity_field::position_x, entity.x)
      .f32(protocol::entity_field::position_y, entity.y)
      .u16(protocol::entity_field::angle, entity.angle).finish();
}

inline std::vector<std::uint8_t> radius_delta(std::uint32_t handle, float radius) {
  if (!handle || !std::isfinite(radius) || radius <= 0) {
    throw std::runtime_error("Invalid radius projection");
  }
  return SparseEntity(handle).f32(protocol::entity_field::radius, radius).finish();
}

// The packet handler strips world_snapshot/epoch before queueing to the world reader,
// which reads tick, input ACK and the byte length of the whole deletion/entity block.
// The command consumer skips that
// block for an already-read tick before parsing embedded commands. Counting
// only deletions makes an old snapshot's entity bytes look like commands.
inline std::vector<std::uint8_t>
snapshot_frame(std::uint32_t epoch, std::uint32_t tick, std::uint32_t input_ack,
               std::span<const std::uint32_t> deleted,
               std::span<const std::vector<std::uint8_t>> entities,
               std::span<const std::vector<std::uint8_t>> commands = {}) {
  if (deleted.size() > 32767 || entities.size() > 32767) {
    throw std::runtime_error("Oversized local world projection");
  }
  Writer deletion;
  deletion.varuint(static_cast<std::uint32_t>(deleted.size()));
  for (std::uint32_t byte = 0; byte < protocol::transport::snapshot_deletion_prefix_bytes; ++byte) {
    deletion.u8(0);
  }
  for (const auto handle : deleted) {
    if (!handle) {
      throw std::runtime_error("Cannot delete the entity terminator");
    }
    deletion.u32(handle);
  }
  std::uint64_t projection_bytes = deletion.bytes.size() +
      protocol::transport::snapshot_entity_prefix_bytes + sizeof(std::uint32_t);
  for (const auto& record : entities) {
    if (record.size() < 6) {
      throw std::runtime_error("Invalid projected entity record");
    }
    projection_bytes += record.size();
    if (projection_bytes > std::numeric_limits<std::uint32_t>::max()) {
      throw std::runtime_error("Oversized local world projection");
    }
  }
  Writer writer;
  writer.u8(protocol::transport::world_snapshot)
      .varuint(epoch)
      .varuint(tick)
      .varuint(input_ack)
      .varuint(static_cast<std::uint32_t>(projection_bytes))
      .append(deletion.bytes);
  // The original world reader has separate reserved prefixes before and after
  // deleted handles. Their sizes are version facts, independent of the trailer.
  for (std::uint32_t byte = 0; byte < protocol::transport::snapshot_entity_prefix_bytes; ++byte) {
    writer.u8(0);
  }
  for (const auto& record : entities) {
    writer.append(record);
  }
  // The command consumer reads embedded commands after the entity terminator. A tag
  // of tick+1 applies an effect only when that projection is newer than the
  // consumer's previous maximum tick (recording seq18300: 41671345 -> tick41671344).
  // The versioned trailer is outside projection_bytes, including on old-tick skips.
  writer.u32(0);
  for (std::uint32_t byte = 0; byte < protocol::transport::snapshot_trailer_bytes; ++byte) {
    writer.u8(0);
  }
  for (const auto& command : commands) {
    if (command.empty() || tick == std::numeric_limits<std::uint32_t>::max()) {
      throw std::runtime_error("Invalid embedded projection command");
    }
    writer.varuint(tick + 1).append(command);
  }
  // Command terminator, two skipped bytes, then the trailing varuint. The consumer's
  // XOR restoration ends at this cursor; all of these bytes must be present.
  writer.varuint(0).u8(0).u8(0).varuint(0);
  return writer.bytes;
}

}  // namespace florr::wire
