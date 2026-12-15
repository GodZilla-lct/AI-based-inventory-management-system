const ApiError = require('../utils/ApiError');

// ABAC helpers: shop staff are limited to their assigned locations, retailers to their own records.
const hasAllLocations = (user) => user.dataScope === 'all';

function assertLocationAccess(user, locationId) {
  if (hasAllLocations(user)) return;
  if (!locationId || !user.locationIds.includes(String(locationId))) {
    throw ApiError.forbidden('You can only work with your own shop.');
  }
}

// Returns a Mongo filter fragment restricting locationId, or {} for unrestricted users.
function locationFilter(user, field = 'locationId') {
  if (hasAllLocations(user)) return {};
  return { [field]: { $in: user.locationIds } };
}

const canSeeCost = (user) => user.permissions.has('product:view_cost');

module.exports = { hasAllLocations, assertLocationAccess, locationFilter, canSeeCost };
