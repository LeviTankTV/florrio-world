#pragma once

#include <array>

namespace florr::world {

// Shop price weight of every client petal id: premiumPrice from the 52618cae
// petal export. The stock client shows 20 * premiumPrice * rarity multiplier,
// so the server charges the same number the client draws.
inline constexpr std::array<double, 119> petal_premium_price{
    0.0, 0.0, 4.0, 3.0, 0.0, 3.0, 4.0, 3.0,
    2.0, 1.0, 2.0, 2.0, 2.0, 3.0, 3.0, 1.0,
    3.0, 2.0, 4.0, 3.0, 2.0, 3.0, 3.0, 3.0,
    4.0, 4.0, 2.0, 2.0, 1.0, 2.0, 100.0, 3.0,
    1.0, 3.0, 2.0, 3.0, 2.0, 10.0, 2.0, 5.0,
    4.0, 6.0, 2.0, 10.0, 2.0, 5.0, 2.0, 2.0,
    0.5, 3.0, 1.0, 2.0, 1.0, 1.0, 2.0, 2.0,
    2.0, 2.0, 3.0, 2.0, 3.0, 3.0, 3.0, 3.0,
    4.0, 2.0, 3.0, 4.0, 1.0, 2.0, 3.0, 5.0,
    5.0, 3.0, 0.0, 0.0, 2.0, 10.0, 1.0, 2.0,
    5.0, 3.0, 2.0, 2.0, 4.0, 3.0, 2.0, 10.0,
    1.0, 5.0, 3.0, 3.0, 5.0, 30.0, 1.0, 2.0,
    2.0, 10.0, 2.0, 3.0, 2.0, 3.0, 2.0, 4.0,
    0.0, 2.0, 2.0, 2.0, 0.0, 10.0, 1.0, 1.0,
    1.0, 1.0, 4.0, 0.0, 1.0, 2.0, 0.0,
};

}  // namespace florr::world
