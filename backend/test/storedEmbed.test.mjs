import { test } from "node:test";
import assert from "node:assert/strict";
import { marshall } from "@aws-sdk/util-dynamodb";
import { MARSHALL_OPTIONS } from "../dist/dynamo.js";
import { parseInstagramEmbedHtml } from "../dist/embed/instagram.js";

const reelWithoutVideoUrl = () => {
  const context = {
    context: {},
    gql_data: {
      shortcode_media: {
        is_video: true,
        display_url: "https://scontent-syd2-1.cdninstagram.com/v/t51/thumb.jpg",
        dimensions: { width: 640, height: 1136 },
        owner: { username: "someone" },
        edge_media_to_caption: { edges: [{ node: { text: "a reel" } }] },
      },
    },
  };
  return `<script>{"contextJSON":${JSON.stringify(JSON.stringify(context))}}</script>`;
};

test("a reel whose embed page omits video_url parses to an image card with no undefined fields", () => {
  const embed = parseInstagramEmbedHtml(reelWithoutVideoUrl());
  assert.deepEqual(embed, {
    platform: "instagram",
    title: "@someone",
    description: "a reel",
    image: "https://scontent-syd2-1.cdninstagram.com/v/t51/thumb.jpg",
  });
  assert.ok(!("video" in embed));
});

test("the stored embed marshals for DynamoDB even with undefined fields", () => {
  const embed = { platform: "instagram", title: "@someone", description: "", image: "https://a.cdninstagram.com/i.jpg", video: undefined };
  assert.throws(() => marshall({ ":embed": embed }));
  assert.doesNotThrow(() => marshall({ ":embed": embed }, MARSHALL_OPTIONS));
});
