// City coordinates (lon, lat) for routing. Branches and retailers are placed by their city field.
// The web map keeps the same table so pins and routes line up.
const CITIES = {
  Karachi: [67.01, 24.86], Lahore: [74.36, 31.52], Islamabad: [73.05, 33.68], Rawalpindi: [73.02, 33.57], Faisalabad: [73.14, 31.45],
  Multan: [71.52, 30.16], Peshawar: [71.52, 34.02], Quetta: [66.98, 30.18], Hyderabad: [68.36, 25.4], Gujranwala: [74.19, 32.19],
  Sialkot: [74.52, 32.49], Gujrat: [74.08, 32.57], Sahiwal: [73.11, 30.67], Bahawalpur: [71.69, 29.35], Sargodha: [72.67, 32.08],
  Sukkur: [68.86, 27.7], Larkana: [68.21, 27.56], 'Rahim Yar Khan': [70.3, 28.42], 'Dera Ghazi Khan': [70.63, 30.05], Jhelum: [73.73, 32.93],
  Abbottabad: [73.21, 34.15], Mardan: [72.04, 34.2], Swat: [72.36, 34.77], Mingora: [72.36, 34.77], Gilgit: [74.31, 35.92], Skardu: [75.63, 35.3],
  Muzaffarabad: [73.47, 34.37], Gwadar: [62.33, 25.13], Turbat: [63.05, 26.0], Kasur: [74.45, 31.12], Okara: [73.45, 30.81], Sheikhupura: [73.98, 31.71],
  'Mirpur Khas': [69.01, 25.53], Nawabshah: [68.41, 26.24], Chiniot: [72.98, 31.72], Kohat: [71.44, 33.58], 'Dera Ismail Khan': [70.9, 31.83],
};

const ROAD_FACTOR = 1.3; // roads are longer than the straight line
const AVG_KMH = 50; // loaded truck, including stops
const HANDLING_MIN = 30; // unloading at the retailer
const SAME_CITY_KM = 12;

const findCity = (c) => Object.keys(CITIES).find((k) => k.toLowerCase() === String(c || '').trim().toLowerCase());

function haversineKm([lon1, lat1], [lon2, lat2]) {
  const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

/** Planned route between two cities. Unknown cities still get a route, with null coordinates and a default distance. */
function planRoute(fromCity, toCity) {
  const fk = findCity(fromCity); const tk = findCity(toCity);
  const from = { city: fk || fromCity || null, lon: fk ? CITIES[fk][0] : null, lat: fk ? CITIES[fk][1] : null };
  const to = { city: tk || toCity || null, lon: tk ? CITIES[tk][0] : null, lat: tk ? CITIES[tk][1] : null };
  let distanceKm = 150; // fallback when a city is not on the list
  if (fk && tk) distanceKm = fk === tk ? SAME_CITY_KM : Math.round(haversineKm(CITIES[fk], CITIES[tk]) * ROAD_FACTOR);
  const durationMin = Math.round((distanceKm / AVG_KMH) * 60 + HANDLING_MIN);
  return { from, to, distanceKm, durationMin };
}

module.exports = { CITIES, findCity, planRoute, haversineKm };
