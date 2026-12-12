export const ONE_MIB = 1024 * 1024;

const IMAGE = '<img class="EmbeddedMediaImage" alt="post" src="https://scontent.cdninstagram.com/v/a.jpg?a=1&amp;b=2" />';
const USERNAME = '<span class="UsernameText">someone</span>';
const repeatTo = (unit, bytes) => unit.repeat(Math.ceil(bytes / unit.length)).slice(0, bytes);

export const adversarialInputs = {
  rawAngleBracketsInCaption: `${IMAGE}${USERNAME}<div class="Caption">${repeatTo("<", ONE_MIB)}<div class="CaptionComments"></div></div>`,
  rawAngleBracketsInCappedCaption: `${IMAGE}${USERNAME}<div class="Caption">${repeatTo("<", 60 * 1024)}<div class="CaptionComments"></div></div>`,
  unclosedImageTags: repeatTo('<img class="EmbeddedMediaImage"', ONE_MIB),
  unclosedUsernameLinks: `${IMAGE}${repeatTo('<a class="CaptionUsername"', ONE_MIB)}`,
  unclosedCaptions: `${IMAGE}${USERNAME}${repeatTo('<div class="Caption">', ONE_MIB)}`,
};
