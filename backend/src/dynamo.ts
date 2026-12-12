import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

export const MARSHALL_OPTIONS = { removeUndefinedValues: true } as const;

export const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: MARSHALL_OPTIONS });

export const requireEnv = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing Environment Variable: ${name}`);
  return value;
};

export const isConditionFailure = (e: any) => e?.name === "ConditionalCheckFailedException";
