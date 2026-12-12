import cf from 'cloudfront';

const CODE = /^[A-Za-z0-9_-]{1,64}$/;
const CRAWLER_UA =
  /discordbot|twitterbot|facebookexternalhit|facebot|slackbot|telegrambot|whatsapp|linkedinbot|embedly|skypeuripreview|redditbot|applebot|googlebot|bingbot/i;
const PAGES = [];
const ASSETS = {};

function respond(statusCode, statusDescription) {
  return {
    statusCode: statusCode,
    statusDescription: statusDescription,
    headers: { 'cache-control': { value: 'public, max-age=3600' } },
  };
}

function isRead(request) {
  return request.method === 'GET' || request.method === 'HEAD';
}

function userAgent(request) {
  const header = request.headers['user-agent'];
  return header ? header.value : '';
}

function shortCode(request, code) {
  request.uri = CRAWLER_UA.test(userAgent(request)) ? '/r/' + code + '/' : '/r/' + code;
  return request;
}

function site(request) {
  if (!isRead(request)) {
    return respond(405, 'Method Not Allowed');
  }
  cf.selectRequestOriginById('site');
  request.uri = '/index.html';
  return request;
}

function handler(event) {
  const request = event.request;
  const uri = request.uri;

  if (uri.indexOf('.') !== -1) {
    if (ASSETS[uri] !== 1) {
      return respond(404, 'Not Found');
    }
    return isRead(request) ? request : respond(405, 'Method Not Allowed');
  }
  if (uri === '/api' || uri.startsWith('/api/')) {
    request.uri = uri.slice(4) || '/';
    return request;
  }
  if (uri.startsWith('/r/')) {
    const code = uri.slice(3).replace(/\/$/, '');
    return CODE.test(code) ? shortCode(request, code) : respond(404, 'Not Found');
  }

  const segments = uri.split('/').filter(Boolean);
  if (segments.length === 1 && CODE.test(segments[0]) && PAGES.indexOf(segments[0]) === -1) {
    return shortCode(request, segments[0]);
  }
  return site(request);
}
