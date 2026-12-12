import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import randomWords from "random-words";
import { doc, isConditionFailure, requireEnv } from "./dynamo";
import type { StoredEmbed } from "./embed/types";
import type { AcceptedMediaUrl, MediaKind, RequestedMedia } from "./embed/signedMediaUrl";

const FULL_URL_INDEX = "fullURL-index";

const table = () => requireEnv("SHORT_URLS_TABLE");

export const generateCode = () => randomWords({ exactly: 3, join: "", maxLength: 4 });

export const findCodeByFullURL = async (fullURL: string) => {
  const res = await doc.send(
    new QueryCommand({
      TableName: table(),
      IndexName: FULL_URL_INDEX,
      KeyConditionExpression: "fullURL = :u",
      ExpressionAttributeValues: { ":u": fullURL },
      Limit: 1,
    })
  );
  return res.Items?.[0]?.code as string | undefined;
};

export const createShortUrl = async (code: string, fullURL: string, media?: RequestedMedia) => {
  try {
    await doc.send(
      new PutCommand({
        TableName: table(),
        Item: {
          code,
          fullURL,
          clicks: 0,
          videoUrl: media?.video?.url,
          videoExpiresAt: media?.video?.expiresAt,
          videoWidth: media?.video?.width,
          videoHeight: media?.video?.height,
          imageUrl: media?.image?.url,
          imageExpiresAt: media?.image?.expiresAt,
        },
        ConditionExpression: "attribute_not_exists(code)",
      })
    );
    return true;
  } catch (e) {
    if (isConditionFailure(e)) return false;
    throw e;
  }
};

export const saveMediaUrl = async (code: string, kind: MediaKind, media: AcceptedMediaUrl) => {
  const hasDimensions = kind === "video" && media.width !== undefined && media.height !== undefined;
  const sets = ["#url = :url", "#expiresAt = :expiresAt"];
  const removes: string[] = [];
  const names: Record<string, string> = { "#url": `${kind}Url`, "#expiresAt": `${kind}ExpiresAt` };
  const values: Record<string, unknown> = { ":url": media.url, ":expiresAt": media.expiresAt };
  if (kind === "video") {
    names["#width"] = "videoWidth";
    names["#height"] = "videoHeight";
    if (hasDimensions) {
      sets.push("#width = :width", "#height = :height");
      values[":width"] = media.width;
      values[":height"] = media.height;
    } else {
      removes.push("#width", "#height");
    }
  }
  try {
    await doc.send(
      new UpdateCommand({
        TableName: table(),
        Key: { code },
        UpdateExpression: `SET ${sets.join(", ")}${removes.length ? ` REMOVE ${removes.join(", ")}` : ""}`,
        ConditionExpression:
          "attribute_exists(code) AND (attribute_not_exists(#expiresAt) OR #expiresAt < :expiresAt)",
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
      })
    );
    return true;
  } catch (e) {
    if (isConditionFailure(e)) return false;
    throw e;
  }
};

export const getFullURL = async (code: string) => {
  const res = await doc.send(
    new GetCommand({ TableName: table(), Key: { code }, ProjectionExpression: "fullURL" })
  );
  return res.Item?.fullURL as string | undefined;
};

export const recordClick = async (code: string) => {
  try {
    const res = await doc.send(
      new UpdateCommand({
        TableName: table(),
        Key: { code },
        UpdateExpression: "ADD clicks :one",
        ConditionExpression: "attribute_exists(code)",
        ExpressionAttributeValues: { ":one": 1 },
        ReturnValues: "ALL_NEW",
      })
    );
    return res.Attributes?.fullURL as string | undefined;
  } catch (e) {
    if (isConditionFailure(e)) return undefined;
    throw e;
  }
};

export const getClicks = async (code: string) => {
  const res = await doc.send(
    new GetCommand({ TableName: table(), Key: { code }, ProjectionExpression: "clicks" })
  );
  return res.Item ? (res.Item.clicks as number) : undefined;
};

export const getLinkForCrawler = async (code: string) => {
  const res = await doc.send(
    new GetCommand({
      TableName: table(),
      Key: { code },
      ProjectionExpression: "fullURL, embed, embedExpiresAt, videoUrl, videoWidth, videoHeight, imageUrl",
    })
  );
  return res.Item as
    | { fullURL: string; embed?: StoredEmbed; embedExpiresAt?: number; videoUrl?: string; videoWidth?: number; videoHeight?: number; imageUrl?: string }
    | undefined;
};

export const saveEmbed = async (code: string, embed: StoredEmbed, embedExpiresAt: number) => {
  await doc.send(
    new UpdateCommand({
      TableName: table(),
      Key: { code },
      UpdateExpression: "SET embed = :embed, embedExpiresAt = :expiresAt",
      ConditionExpression: "attribute_exists(code)",
      ExpressionAttributeValues: { ":embed": embed, ":expiresAt": embedExpiresAt },
    })
  );
};
