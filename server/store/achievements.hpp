#pragma once
// Unified achievement engine.
//
// The original client draws the achievement list and the "Achievement
// unlocked" popup entirely from the 142-byte `progress` blob in the guest
// profile (one byte per achievement index from achievements.txt, 255 =
// completed). The server is the authority on completion: it reads the player's
// persisted statistics, evaluates every achievement here, and pushes the
// refreshed blob back to the client. A bump of the profile version (done by
// Guests::sync_achievements when something new completes) makes
// Session::append_profile_update resend the profile, which is what makes the
// client notice the newly finished achievements and pop the notification.
//
// Achievements are added incrementally: each one is wired here as soon as its
// condition and threshold are known. `AchStats` grows with the server's
// tracked statistics.
#include <algorithm>
#include <cstdint>
#include <string>
#include <vector>

namespace florr::store {

// Snapshot of everything the engine may need to evaluate completion. Kept
// flat and cheap to build so sync_achievements can call it on stat changes.
struct AchStats {
  std::vector<std::string> visited_maps;  // map_ids the account has visited
  std::uint64_t deaths{};                 // world_progress.death_count
  // Filled in as more achievement batches land:
  // std::int64_t crafts, craft_fail; std::int64_t craft_rarity[7];
  // std::vector<MobDefeatCount> defeats; std::int64_t experience; ...
};

namespace ach {

// One byte per achievement index (achievements.txt indices 0..141).
inline constexpr std::size_t kCount = 142;
inline constexpr std::uint8_t kCompleted = 255;

// Evaluate completion from a stats snapshot. Returns a kCount-byte vector.
inline std::vector<std::uint8_t> evaluate(const AchStats& s) {
  std::vector<std::uint8_t> progress(kCount, 0);
  const auto visited = [&](const char* map_id) {
    return std::find(s.visited_maps.begin(), s.visited_maps.end(), map_id) !=
           s.visited_maps.end();
  };
  const auto mark = [&](std::size_t index, bool done) {
    if (done && index < kCount) progress[index] = kCompleted;
  };

  // --- Visit the planes (Achievements/30..34, 42) ---
  mark(30, visited("desert"));
  mark(31, visited("ocean"));
  mark(32, visited("jungle"));
  // 33 Ant Hell / 34 Sewers / 42 "Go to WHERE?!" (hel) pending their map ids.

  // --- Bad: die once (Achievements/81) ---
  mark(81, s.deaths >= 1);

  // Further batches (craft, conqueror, growing up, ...) are added here as
  // their thresholds are confirmed against the client.
  return progress;
}

}  // namespace ach
}  // namespace store