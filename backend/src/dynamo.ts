import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

export const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export const requireEnv = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing Environment Variable: ${name}`);
  return value;
};

export const isConditionFailure = (e: any) => e?.name === "ConditionalCheckFailedException";
