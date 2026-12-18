// Fictional districts share junction IDs so road edits can be compared across cities.
export const cities = [
  {
    name: "Meridian Classic",
    profile: "V8 streets and hazards",
    origin: 64,
    hospital: [],
    school: [],
    industry: [],
  },
  {
    name: "Port Meridian",
    profile: "Tidal flats · waterfront industry",
    origin: 64,
    hospital: [12, 57],
    school: [7, 49],
    industry: [53, 54, 64, 65, 76],
  },
  {
    name: "Cedar Heights",
    profile: "Wooded ridge · narrow hillside streets",
    origin: 55,
    hospital: [14, 62],
    school: [23, 52, 60],
    industry: [9, 10, 21],
  },
  {
    name: "Ironhaven",
    profile: "Low basin · freight district",
    origin: 68,
    hospital: [19, 47],
    school: [13, 61],
    industry: [2, 3, 4, 5, 15, 16, 26, 55, 56, 66, 67, 68, 69],
  },
];
export function landmark(city: number, b: number) {
  const { hospital, school, industry } = cities[city];
  return hospital.includes(b)
    ? "Hospital"
    : school.includes(b)
      ? "School"
      : industry.includes(b)
        ? "Industry"
        : "";
}
export const junction = (block: number) =>
  (block % 11) + 12 * Math.floor(block / 11);
export function wooded(city: number, b: number) {
  return city === 2 && (b % 11 < 3 || b < 9) && !landmark(city, b);
}
export function homesAt(city: number, i: number) {
  const x = i % 12;
  switch (city) {
    case 1:
      return 1 + Number(x < 5) + Number(i >= 60) + Number(x < 8 && i < 36);
    case 2:
      return 1 + 2 * Number(x >= 5) + Number(i >= 60);
    case 3:
      return 1 + 2 * Number(x >= 6) + Number(i >= 48 && i < 72);
    default:
      return 1 + Number(x < 5) + Number(i >= 60);
  }
}
export function restriction(city: number, a: number, b: number) {
  if (city === 2 && b === a + 12 && [3, 4, 15, 26, 62, 73, 74].includes(a))
    return "Ridge";
  if (city === 3 && b === a + 1 && [5, 29, 41, 52, 76, 88].includes(a))
    return "Rail yard";
  return "";
}
export function terrain(city: number, i: number) {
  const x = i % 12,
    bank = Math.abs(Math.floor(i / 12) - 3.5) - 0.5;
  const local = 0.052 * Math.sin(1.38 * x + 0.41 * i);
  if (city === 2) return bank * 0.29 + Math.max(0, 7 - x) * 0.155 + local;
  if (city === 3) return bank * 0.078 + Math.abs(3 - x) * 0.057 + local;
  return bank * 0.16 + 0.06 * Math.cos(x * 0.72) + local;
}
