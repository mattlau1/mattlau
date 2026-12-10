import express, { ErrorRequestHandler } from "express";
import cors from "cors";
import serverless from "serverless-http";
import { connectDB } from "./db";
import shortenerRoutes from "./routes/shortener";
import redirectRoutes from "./routes/redirect";
require("dotenv").config();

const IS_LAMBDA = !!process.env.AWS_LAMBDA_FUNCTION_NAME;

if (!process.env.URI) {
  console.error("Missing Environment Variable: URI");
  process.exit(1);
}
const DB_URI = process.env.URI;
connectDB(DB_URI);

const app = express();
app.disable("x-powered-by");

// no-op once connected; re-attempts if the cold-start connection failed
app.use((req, res, next) => {
  connectDB(DB_URI);
  next();
});

// redirects are plain navigations and don't need CORS
app.use(redirectRoutes);

app.use(
  cors({
    origin: IS_LAMBDA ? "https://www.mattlau.dev" : "http://localhost:3000",
    credentials: true,
    optionsSuccessStatus: 200,
  })
);
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Welcome to the mattlau API v5.0");
});

app.use(shortenerRoutes);

const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.sendStatus(500);
};
app.use(errorHandler);

if (IS_LAMBDA) {
  module.exports.handler = serverless(app);
} else {
  const port = process.env.PORT || 5000;
  app.listen(port, () => console.log(`Listening on ${port}`));
}
