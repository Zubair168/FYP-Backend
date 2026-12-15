function calcDistanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

function estimateDeliveryEta(distanceKm) {
  const minMins = Math.max(15, Math.round(12 + distanceKm * 5));
  const maxMins = minMins + 10;
  return `${minMins}-${maxMins} min`;
}

module.exports = { calcDistanceKm, estimateDeliveryEta };
