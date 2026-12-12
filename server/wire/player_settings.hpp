#pragma once

#include "equipment_projection.hpp"
#include "reader.hpp"
#include "writer.hpp"

#include <cmath>
#include <limits>
#include <optional>
#include <utility>
#include <vector>

namespace florr::wire {

struct SavedLoadout {
  std::uint32_t index{};
  Equipment equipment{};
  float zoom{1};
};
struct PlayerSettings {
  std::vector<SavedLoadout> loadouts;
  std::optional<bool> auto_save;
  // Extra u8 flag fields by tag number (probe: mapping tags to checkbox rows).
  std::vector<std::pair<std::uint32_t, std::uint8_t>> extra;
  // Extra u32 (len=4) flag fields by tag — encoding-variant probe.
  std::vector<std::pair<std::uint32_t, std::uint32_t>> extra32;
};

// Frozen original settings command uses length-prefixed fields with cumulative XOR-1
// tags. Loadout tags are index+1; every definition has twenty descriptors and
// the original saved zoom-slider value (including zero). Unknown outer fields
// retain their boundary.
inline PlayerSettings parse_player_settings(std::span<const std::uint8_t> payload) {
  Reader envelope(payload);
  Reader fields(envelope.take(envelope.varuint()));
  if (!envelope.empty()) throw std::runtime_error("Trailing player settings");
  PlayerSettings result;
  std::uint32_t tag{};
  for (;;) {
    const auto delta = fields.varuint() xor protocol::tags::xor_mask;
    if (!delta) break;
    if (delta > std::numeric_limits<std::uint32_t>::max() - tag) {
      throw std::runtime_error("Player settings tag overflow");
    }
    tag += delta;
    Reader value(fields.take(fields.varuint()));
    if (tag == 2) {
      std::uint32_t loadout_tag{};
      for (;;) {
        const auto step = value.varuint() xor protocol::tags::xor_mask;
        if (!step) break;
        if (step > 20 - loadout_tag) throw std::runtime_error("Invalid saved loadout index");
        loadout_tag += step;
        SavedLoadout loadout;
        loadout.index = loadout_tag - 1;
        for (auto& item : loadout.equipment) {
          item.type = value.varuint();
          if (item.type) item.rarity = value.u8();
        }
        loadout.zoom = value.f32();
        if (!std::isfinite(loadout.zoom) || loadout.zoom < 0) {
          throw std::runtime_error("Invalid saved loadout zoom");
        }
        result.loadouts.push_back(loadout);
      }
      if (!value.empty()) throw std::runtime_error("Trailing saved loadouts");
    } else if (tag == 18) {
      const auto enabled = value.u8();
      if (enabled > 1 || !value.empty()) throw std::runtime_error("Invalid loadout auto-save");
      result.auto_save = enabled != 0;
    }
  }
  if (!fields.empty()) throw std::runtime_error("Trailing player settings fields");
  return result;
}

inline std::vector<std::uint8_t> player_settings_command(const PlayerSettings& settings) {
  Writer fields;
  std::uint32_t tag{};
  if (!settings.loadouts.empty()) {
    Writer loadouts;
    std::uint32_t previous{};
    for (const auto& loadout : settings.loadouts) {
      const auto next = loadout.index + 1;
      if (next <= previous || next > 20 || !std::isfinite(loadout.zoom) || loadout.zoom < 0) {
        throw std::runtime_error("Invalid saved loadout");
      }
      loadouts.varuint((next - previous) xor protocol::tags::xor_mask);
      for (const auto& item : loadout.equipment) {
        loadouts.varuint(item.type);
        if (item.type) loadouts.u8(item.rarity);
      }
      loadouts.f32(loadout.zoom);
      previous = next;
    }
    loadouts.varuint(protocol::tags::end);
    fields.varuint(2u xor protocol::tags::xor_mask).varuint(static_cast<std::uint32_t>(loadouts.bytes.size()))
        .append(loadouts.bytes);
    tag = 2;
  }
  std::uint32_t last = tag;
  if (settings.auto_save) {
    fields.varuint((18u - tag) xor protocol::tags::xor_mask).varuint(1).u8(*settings.auto_save ? 1 : 0);
    last = 18;
  }
  // Extra u8 flag fields continue the cumulative tag sequence.
  for (const auto& [tag_no, value] : settings.extra) {
    fields.varuint((tag_no - last) xor protocol::tags::xor_mask).varuint(1).u8(value);
    last = tag_no;
  }
  // Extra u32 (len=4) flag fields — encoding-variant probe.
  for (const auto& [tag_no, value] : settings.extra32) {
    fields.varuint((tag_no - last) xor protocol::tags::xor_mask).varuint(4);
    for (int b = 0; b < 4; ++b) fields.u8(static_cast<std::uint8_t>((value >> (8 * b)) & 0xff));
    last = tag_no;
  }
  fields.varuint(protocol::tags::end);
  return Writer{}.varuint(protocol::server_command::settings).varuint(static_cast<std::uint32_t>(fields.bytes.size()))
      .append(fields.bytes).bytes;
}

}  // namespace florr::wire
