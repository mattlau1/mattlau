import mongoose from "mongoose";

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
        connecting = null;
      }
    );
  }
  return connecting;
};
