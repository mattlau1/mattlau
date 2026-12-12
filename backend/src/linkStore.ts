import { ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { doc, isConditionFailure, requireEnv } from "./dynamo";
import type { LinkStore, StoredLink } from "./scrubStoredUrls";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const dynamoLinkStore = (pageDelayMs = 250): LinkStore => {
  const TableName = requireEnv("SHORT_URLS_TABLE");
  return {
    scan: async (visit) => {
      let startKey: Record<string, unknown> | undefined;
      do {
        const page = await doc.send(
          new ScanCommand({
            TableName,
            ProjectionExpression: "#c, fullURL",
            ExpressionAttributeNames: { "#c": "code" },
            ExclusiveStartKey: startKey,
            Limit: 100,
          })
        );
        for (const item of page.Items ?? []) await visit(item as StoredLink);
        startKey = page.LastEvaluatedKey;
        if (startKey) await sleep(pageDelayMs);
      } while (startKey);
    },
    replaceUrl: async (code, oldURL, newURL) => {
      try {
        await doc.send(
          new UpdateCommand({
            TableName,
            Key: { code },
            UpdateExpression: "SET fullURL = :new REMOVE embed, embedExpiresAt",
            ConditionExpression: "fullURL = :old",
            ExpressionAttributeValues: { ":new": newURL, ":old": oldURL },
          })
        );
        return true;
      } catch (e) {
        if (isConditionFailure(e)) return false;
        throw e;
      }
    },
  };
};
