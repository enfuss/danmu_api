import { lookup as dnsLookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { Agent } from 'node:https';

let reserved;
let globalIPv6;

function addressRanges() {
  reserved = new BlockList();
  // Reject special-use IPv4 and IPv6 ranges in addition to private and loopback addresses.
  // https://www.iana.org/assignments/iana-ipv4-special-registry
  // https://www.iana.org/assignments/iana-ipv6-special-registry
  for (const [ip, bits] of [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
    ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
    ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
  ]) reserved.addSubnet(ip, bits, 'ipv4');
  for (const [ip, bits] of [
    ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
  ]) reserved.addSubnet(ip, bits, 'ipv6');
  globalIPv6 = new BlockList();
  globalIPv6.addSubnet('2000::', 3, 'ipv6');
}

export function isPublicSegmentAddress(address) {
  const family = isIP(address);
  if (!reserved) addressRanges();
  if (family === 4) return !reserved.check(address, 'ipv4');
  return family === 6 && globalIPv6.check(address, 'ipv6') && !reserved.check(address, 'ipv6');
}

let segmentAgent;

// The connection uses the checked DNS results directly, without resolving the hostname again.
export function publicSegmentAgent() {
  if (!segmentAgent) {
    segmentAgent = new Agent({
      lookup(hostname, options, callback) {
        dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
          if (error) return callback(error);
          if (!addresses.length || addresses.some(({ address }) => !isPublicSegmentAddress(address))) {
            return callback(new Error('Segment hostname did not resolve exclusively to public addresses'));
          }
          if (options.all) return callback(null, addresses);
          callback(null, addresses[0].address, addresses[0].family);
        });
      },
    });
  }
  return segmentAgent;
}
