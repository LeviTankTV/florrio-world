#pragma once

#include "reader.hpp"
#include "protocol.hpp"
#include "reliable.hpp"
#include "writer.hpp"

#include <array>
#include <cstdint>
#include <cstdlib>
#include <span>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace florr::wire {

inline constexpr std::string_view identity_build = protocol::build;

struct GuestHello {
  std::string player_id;
};

// Guest transport writer: guest_hello, build C string, persisted cp6_player_id C string,
// build C string. This is the guest identification path, not OAuth.
inline GuestHello parse_guest_hello(std::span<const std::uint8_t> frame) {
  Reader reader(frame);
  if (reader.u8() != protocol::transport::guest_hello) {
    throw std::runtime_error("Expected guest identification");
  }
  const auto protocol_build = reader.cstring(40);
  auto player_id = reader.cstring(128);
  const auto resource_build = reader.cstring(40);
  if (!reader.empty()) {
    throw std::runtime_error("Trailing identification fields");
  }
  if (protocol_build != identity_build || resource_build != identity_build) {
    throw std::runtime_error("Unsupported client build");
  }
  return {std::move(player_id)};
}

// f2357 command identity persists cp6_player_id through the original client.
inline std::vector<std::uint8_t> identity_command(std::string_view token) {
  if (token.empty() || token.size() > 128) {
    throw std::runtime_error("Invalid local guest token");
  }
  return Writer{}.varuint(protocol::server_command::identity).cstring(token).bytes;
}

// These are fixed widths in f2594, independently of the sparse catalog export.
// The meaning of the extra inventory row and individual progress bits is unknown.
struct GuestProfile {
  static constexpr std::size_t gallery_species = protocol::profile::gallery_species;
  static constexpr std::size_t gallery_rarities = 8;

  // Public account ID / resident credential user.id; identity carries the bearer.
  std::string token;
  // The native login UI displays the second string through UI/Login/SupportPIN. The third
  // string is the permanent nickname consumed by the title and HUD.
  std::string support_pin;
  std::string nickname;
  std::int64_t experience{};
  // Account star balance (shop currency). Probe: the first ZigZag i64 of the profile,
  // written as 0 until now, sits next to the Level Bar value; WORLD_STARS_TEST sets it.
  std::int64_t stars{};
  std::array<std::uint32_t, protocol::profile::inventory_count> inventory{};
  std::array<std::uint8_t, protocol::profile::progress_bytes> progress{};
  std::array<std::uint8_t, protocol::profile::talent_bytes> talents{};
  std::array<std::uint32_t, gallery_species * gallery_rarities> mob_defeats{};
  std::uint16_t visited_main_maps{};
  // Daily bonus activation time (unix seconds). Zero means "never activated".
  double bonus_activated_at{};
  // Day number inside the seven-day bonus cycle; the client lights one wheel
  // segment per day and the centre on the x12 day.
  std::uint32_t bonus_streak{};
  // Decode harness: extra flag+time records appended to the bonus tag.
  std::uint32_t bonus_tail{};
  // Daily shop (profile tag 10, read by f2540 -> f1608 -> f479): variant 1 carries
  // ten slots of {petal type, rarity, extra}. When shop_present is false the tag is
  // not sent and the Shop tab keeps showing question marks.
  struct ShopSlot {
    std::uint8_t type{};    // client petal id, 0 = empty slot, must be < 119
    std::uint8_t rarity{};  // client rarity, 0..9
    std::uint8_t extra{};   // third byte of the slot (meaning not decoded yet)
  };
  static constexpr std::size_t shop_slot_count = 10;
  bool shop_present{};
  std::array<ShopSlot, shop_slot_count> shop_slots{};
  // Raw extra tag bytes for decode experiments, taken from
  // data/local/profile_extra.txt (hex). Empty in normal play.
  std::vector<std::uint8_t> extra_profile_tags;
  bool has_passkey{};
};

// f2357 command profile -> length-prefixed blob -> f2594 full account.
// f2594's Gallery extension sends an f2592 blob. Each species has an
// eight-rarity presence mask, with absolute counts for set bits in bit order.
inline std::vector<std::uint8_t> profile_command(const GuestProfile& profile) {
  if (profile.token.empty() || profile.token.size() > 128 ||
      profile.support_pin.size() > 96 || profile.nickname.size() > 96) {
    throw std::runtime_error("Invalid local profile strings");
  }
  Writer body;
  body.varuint(protocol::profile::version)
      .cstring(profile.token)
      .cstring(profile.support_pin)
      .cstring(profile.nickname);
  // Optional u64 right after the nickname. WORLD_PROFILE_PURCHASED=N sends the
  // value N, so the client can see a star purchase history.
  const char* purchased = std::getenv("WORLD_PROFILE_PURCHASED");
  const long long purchased_value = purchased != nullptr ? std::strtoll(purchased, nullptr, 10) : 0;
  if (purchased_value > 0) {
    body.u8(1).varint64(purchased_value);
  } else {
    body.u8(0);
  }
  // The second ZigZag i64 updates the native Level Bar.
  body.varint64(profile.stars).varint64(profile.experience);
  for (const auto count : profile.inventory) {
    body.varuint(count);
  }
  body.append(profile.progress);
  // Fourth packed profile flag in f2594 (bit 3 = passkey).
  // WORLD_PROFILE_FLAGS adds bits for probing: a supporter flag unlocks the
  // fourth challenge card.
  {
    std::uint8_t flags = profile.has_passkey ? 8 : 0;
    if (const char* text = std::getenv("WORLD_PROFILE_FLAGS"); text != nullptr)
      flags = static_cast<std::uint8_t>(flags | std::strtoul(text, nullptr, 0));
    body.u8(flags);
  }
  body.u8(0);       // signed varint zero.
  body.varuint(0);  // consumed but not used by this client build.

  // f2594 accumulates setting tags by (wire varuint XOR tags::xor_mask). Talents are
  // 112 talent bits. Always send all 14 bytes so Reset clears existing bits.
  body.varuint(protocol::profile::talents ^ protocol::tags::xor_mask)
      .varuint(static_cast<std::uint32_t>(profile.talents.size()))
      .append(profile.talents);

  std::array<std::uint8_t, GuestProfile::gallery_species> gallery_masks{};
  Writer gallery_counts;
  for (std::size_t index = 0; index < profile.mob_defeats.size(); ++index) {
    const auto count = profile.mob_defeats[index];
    if (count == 0) continue;
    constexpr auto rarities = GuestProfile::gallery_rarities;
    gallery_masks[index / rarities] |= static_cast<std::uint8_t>(1u << (index % rarities));
    gallery_counts.varuint(count);
  }
  std::uint32_t extension = protocol::profile::talents;
  if (!gallery_counts.bytes.empty()) {
    auto gallery = Writer{}.varuint(static_cast<std::uint32_t>(gallery_masks.size()))
                        .append(gallery_masks).append(gallery_counts.bytes);
    body.varuint((protocol::profile::gallery - extension) ^ protocol::tags::xor_mask)
        .varuint(static_cast<std::uint32_t>(gallery.bytes.size()))
        .append(gallery.bytes);
    extension = protocol::profile::gallery;
  }
  // The visited_maps extension is the native home-map picker's bitset.
  body.varuint((protocol::profile::visited_maps - extension) ^ protocol::tags::xor_mask)
      .varuint(2).u16(profile.visited_main_maps);
  // Tags are strictly ascending; each one is sent as a delta from the previous tag.
  std::uint32_t previous_tag = protocol::profile::visited_maps;
  // Shop tag: tag 10 = varuint variant 1, then ten slots. A slot is a varuint petal
  // type, a raw rarity byte only when the type is non-zero, and a varuint extra byte.
  // The client zeroes a slot whose type is 119..255 or whose rarity is above 9.
  if (profile.shop_present) {
    constexpr std::uint32_t shop_tag = 10;
    Writer payload;
    payload.varuint(1);
    for (const auto& slot : profile.shop_slots) {
      if (slot.type >= 119 || slot.rarity > 9 || slot.extra > 127) {
        throw std::runtime_error("Invalid shop slot");
      }
      payload.varuint(slot.type);
      if (slot.type != 0) payload.u8(slot.rarity);
      payload.varuint(slot.extra);
    }
    body.varuint((shop_tag - previous_tag) ^ protocol::tags::xor_mask)
        .varuint(static_cast<std::uint32_t>(payload.bytes.size()))
        .append(payload.bytes);
    previous_tag = shop_tag;
  }
  // Bonus tag: tag 11 of the profile tag stream carries the bonus state.
  // Payload: one flag byte, then the f64 activation time when the flag is set.
  // The client itself decides "active" while now < activation + 7200 s.
  {
    constexpr std::uint32_t bonus_tag = 11;
    Writer payload;
    if (profile.bonus_activated_at > 0) {
      payload.u8(1).f64(profile.bonus_activated_at);
    } else {
      payload.u8(0);
    }
    // Extra records for field probing: a leading kind byte, then the same
    // flag+time shape. Kinds 2..N follow the bonus record.
    for (std::uint32_t record = 0; record < profile.bonus_tail; ++record) {
      payload.u8(static_cast<std::uint8_t>(2 + record)).u8(1).f64(profile.bonus_activated_at);
    }
    // Tags are sent as deltas from the previous tag, XORed with the stream
    // mask, exactly like talents, gallery and visited maps above.
    body.varuint((bonus_tag - previous_tag) ^ protocol::tags::xor_mask)
        .varuint(static_cast<std::uint32_t>(payload.bytes.size()))
        .append(payload.bytes);
  }
  // Day counter of the seven-day bonus cycle: the client lights one wheel
  // segment per day and the centre on the x12 day. Tag 12 carries it as a
  // plain varuint; tag 11 above is the flag and the activation time.
  if (profile.bonus_streak > 0) {
    body.varuint((12U - 11U) ^ protocol::tags::xor_mask)
        .varuint(1)
        .varuint(profile.bonus_streak);
  }
  if (!profile.extra_profile_tags.empty()) {
    body.append(profile.extra_profile_tags);
  }
  body.varuint(protocol::tags::end);
  Writer result;
  result.varuint(protocol::server_command::profile)
      .varuint(static_cast<std::uint32_t>(body.bytes.size())).append(body.bytes);
  return result.bytes;
}

inline std::vector<std::uint8_t> profile_command(std::string_view token,
                                                 std::string_view nickname) {
  GuestProfile profile;
  profile.token = token;
  profile.nickname = nickname;
  return profile_command(profile);
}

// f2357 command notice: original system-message consumer (UTF-8 C string + RGB).
// Used for explicit feedback on requests outside the W1 implementation.
inline std::vector<std::uint8_t> notice_command(std::string_view message,
                                                std::uint8_t r = 255,
                                                std::uint8_t g = 210,
                                                std::uint8_t b = 120) {
  if (message.size() > 512) {
    throw std::runtime_error("Oversized server notice");
  }
  return Writer{}.varuint(protocol::server_command::notice)
      .cstring(message).u8(r).u8(g).u8(b).bytes;
}

// f4902 transport disconnect + reason. 4 is kProtocolError. Restrict to reasons which
// do not invoke the client's version-reload branch (0 and 1 do).
inline std::vector<std::uint8_t> rejection_frame(std::uint32_t reason = 4) {
  if (reason < 2 || reason > 10) {
    throw std::runtime_error("Unsafe disconnect reason");
  }
  return Writer{}.u8(protocol::transport::disconnect).varuint(reason).bytes;
}

struct ReliableCommand {
  std::uint32_t sequence;
  std::vector<std::uint8_t> command;
};

// Returned bytes are the logical frame. Apply Codec::encode_server once.
inline std::vector<std::uint8_t> reliable_frame(std::uint32_t epoch,
                                                std::span<const ReliableCommand> commands) {
  if (commands.empty()) {
    throw std::runtime_error("Empty reliable command frame");
  }
  Writer body;
  for (const auto& record : commands) {
    if (record.sequence == 0 || record.command.empty()) {
      throw std::runtime_error("Invalid reliable command");
    }
    body.varuint(record.sequence).append(record.command);
  }
  transform_reliable_body(body.bytes);
  return Writer{}.u8(protocol::transport::server_reliable).varuint(epoch).append(body.bytes).bytes;
}

}  // namespace florr::wire
