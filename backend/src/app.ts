import express, { ErrorRequestHandler } from "express";
import cors from "cors";
import serverless from "serverless-http";
import shortenerRoutes from "./routes/shortener";
import redirectRoutes from "./routes/redirect";
import { isCapacityError } from "./capacity";
import { JSON_BODY_LIMIT } from "./bodyLimit";

const IS_LAMBDA = !!process.env.AWS_LAMBDA_FUNCTION_NAME;

const app = express();
app.disable("x-powered-by");

app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

app.use(redirectRoutes);

app.use(
  cors({
    origin: IS_LAMBDA ? "https://www.mattlau.dev" : "http://localhost:3000",
    optionsSuccessStatus: 200,
  })
);
app.use(express.json({ limit: JSON_BODY_LIMIT }));

app.get("/", (req, res) => {
  res.send("Welcome to the mattlau API v5.0");
});

app.use(shortenerRoutes);

app.use((req, res) => {
  res.sendStatus(404);
});

const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (isCapacityError(err)) {
    res.set("Retry-After", "5");
    res.sendStatus(503);
    return;
  }
  const status = err?.status >= 400 && err?.status < 500 ? err.status : 500;
  if (status === 500) console.error("Unhandled error", err?.name);
  res.sendStatus(status);
};
app.use(errorHandler);

if (IS_LAMBDA) {
  module.exports.handler = serverless(app);
} else {
  const port = process.env.PORT || 5000;
  app.listen(port, () => console.log(`Listening on ${port}`));
}
