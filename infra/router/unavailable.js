function handler(event) {
  const response = event.response;
  if (response.statusCode !== 429 || response.headers['retry-after']) {
    return response;
  }
  const accept = event.request.headers.accept;
  const wantsPage = accept && accept.value.indexOf('text/html') !== -1;
  const headers = { 'cache-control': { value: 'no-store' } };
  if (wantsPage) {
    headers.location = { value: '/unavailable' };
    return { statusCode: 302, statusDescription: 'Found', headers: headers };
  }
  headers['retry-after'] = { value: '300' };
  return { statusCode: 503, statusDescription: 'Service Unavailable', headers: headers };
}
