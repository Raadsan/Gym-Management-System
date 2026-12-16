/** Make Prisma Decimals and Dates JSON-safe for API responses. */
export function serialize(value) {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => {
      if (v !== null && typeof v === "object" && typeof v.toFixed === "function") {
        return v.toString();
      }
      return v;
    })
  );
}