/**
 * Canonical gym shifts from the gym schedule table.
 * Unique by (name, gender). Times are 24h HH:mm.
 * Order: Male / Female alternating by time of day.
 */
export const DEFAULT_SHIFTS = [
  {
    name: "Morning",
    gender: "MALE",
    startTime: "05:30",
    endTime: "09:00",
    description: "Morning shift for male members (05:30 AM – 09:00 AM).",
    status: "ACTIVE",
    legacyNames: ["Morning Male"],
  },
  {
    name: "Morning",
    gender: "FEMALE",
    startTime: "09:30",
    endTime: "12:30",
    description: "Morning shift for female members (09:30 AM – 12:30 PM).",
    status: "ACTIVE",
    legacyNames: ["Morning Female"],
  },
  {
    name: "Afternoon",
    gender: "MALE",
    startTime: "13:00",
    endTime: "15:30",
    description: "Afternoon shift for male members (01:00 PM – 03:30 PM).",
    status: "ACTIVE",
    legacyNames: ["Afternoon Male"],
  },
  {
    name: "Afternoon",
    gender: "FEMALE",
    startTime: "16:00",
    endTime: "18:30",
    description: "Afternoon shift for female members (04:00 PM – 06:30 PM).",
    status: "ACTIVE",
    legacyNames: ["Afternoon Female"],
  },
  {
    name: "Evening",
    gender: "MALE",
    startTime: "19:00",
    endTime: "23:00",
    description: "Evening shift for male members (07:00 PM – 11:00 PM).",
    status: "ACTIVE",
    legacyNames: ["Evening Male"],
  },
];

export const DEFAULT_WORKING_DAYS = [
  "SATURDAY",
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
];
