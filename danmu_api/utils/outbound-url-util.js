export function parseHttpDestination(value) {
  try {
    const url = new URL(value);
    if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password && !url.port) {
      return url;
    }
  } catch {
    // Invalid URLs are never used as network destinations.
  }
  return null;
}

export function isHostWithin(hostname, domain) {
  return hostname === domain || hostname.endsWith('.' + domain);
}

export function isVideoHost(value, ...domains) {
  const url = parseHttpDestination(value);
  return Boolean(url && domains.some(domain => isHostWithin(url.hostname, domain)));
}

export function isSupportedVideoDestination(value) {
  return isVideoHost(value, 'qq.com', 'iqiyi.com', 'mgtv.com', 'bilibili.com', 'b23.tv', 'youku.com',
    'miguvideo.com', 'sohu.com', 'le.com', 'douyin.com', 'ixigua.com', 'mddcloud.com.cn', 'yfsp.tv');
}

// These are the sources that send the client-supplied segment URL as an HTTP destination.
// The other segment sources interpret the URL field as an ID or pass it to a configured source.
const DIRECT_SEGMENT_HOSTS = new Map([
  ['qq', 'dm.video.qq.com'],
  ['qiyi', 'cmts.iqiyi.com'],
  ['bilibili1', 'api.bilibili.com'],
  ['youku', 'acs.youku.com'],
  ['migu', 'webapi.miguvideo.com'],
  ['sohu', 'api.danmu.tv.sohu.com'],
  ['leshi', 'hd-my.le.com'],
  ['xigua', ['ib.snssdk.com', 'api.ixigua.com', 'api3-normal-c-hl.ixigua.com']],
]);

export function segmentDestinationValidator(type) {
  if (type === 'imgo') {
    return value => {
      const url = parseHttpDestination(value);
      return url?.protocol === 'https:' && ['mgtv.com', 'hunantv.com', 'imgotv.com']
        .some(domain => isHostWithin(url.hostname, domain));
    };
  }
  const allowed = DIRECT_SEGMENT_HOSTS.get(type);
  if (!allowed) return null;
  const hosts = Array.isArray(allowed) ? allowed : [allowed];
  return value => {
    const url = parseHttpDestination(value);
    return url?.protocol === 'https:' && hosts.includes(url.hostname);
  };
}
