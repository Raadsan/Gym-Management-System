export function errorHandler(err, _req, res, _next) {
  const statusCode = err.statusCode || mapPrismaStatus(err) || 500;

  const payload = {
    ok: false,
    message: err.message || "Internal server error",
  };

  if (err.details) {
    payload.details = err.details;
  }

  if (process.env.NODE_ENV !== "production" && statusCode === 500) {
    payload.stack = err.stack;
  }

  res.status(statusCode).json(payload);
}

function mapPrismaStatus(err) {
  switch (err.code) {
    case "P2002":
      err.message = "A record with this value already exists";
      return 409;
    case "P2025":
      err.message = "Record not found";
      return 404;
    case "P2003":
      err.message = "Related record not found";
      return 400;
    case "P2024":
      err.message =
        "Database connection pool busy. Restart the backend server (npm run dev in backend) and try again.";
      return 503;
    default:
      if (
        typeof err.message === "string" &&
        err.message.includes("pool failed to retrieve a connection")
      ) {
        err.message =
          "Could not connect to the database. Check that MySQL is running and restart the backend.";
        return 503;
      }
      return null;
  }
}