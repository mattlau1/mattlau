import mongoose from "mongoose";

// Reuse one connection across warm Lambda invocations. Mongoose buffers queries
// until the connection is open, so handlers don't need to await this.
let connecting: Promise<typeof mongoose> | null = null;

export const connectDB = (uri: string) => {
  if (!connecting) {
    connecting = mongoose.connect(uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
    });
    connecting.then(
      () => console.log("Connected to DB"),
      (e) => {
        console.error("DB connection failed", e);
        connecting = null; // allow a retry on the next request
      }
    );
  }
  return connecting;
};
