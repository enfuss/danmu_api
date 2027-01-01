import assert from 'node:assert/strict';
import test from 'node:test';
import { getPageTitle, httpGet, runWithHttpDestinationPolicy } from '../../utils/http-util.js';
import { Globals } from '../../configs/globals.js';
import { isSupportedVideoDestination, segmentDestinationValidator } from '../../utils/outbound-url-util.js';
import { isPublicSegmentAddress } from '../../utils/public-segment-transport.js';
import { handleRequest } from '../../worker.js';
import { withMockFetch } from '../helpers/context.js';

test('segment destination policies recognize platform endpoints and reject unrelated URLs', () => {
  const validate = segmentDestinationValidator('qq');
  assert.equal(validate('https://dm.video.qq.com/barrage/segment/example'), true);
  assert.equal(validate('https://example.test/segment'), false);
  assert.equal(validate('https://cmts.iqiyi.com/bullet/example'), false);
  assert.equal(validate('https://dm.video.qq.com:8443/segment'), false);
  assert.equal(segmentDestinationValidator('imgo')('https://galaxy.bz.mgtv.com/rdbarrage'), true);
  const xigua = segmentDestinationValidator('xigua');
  assert.equal(xigua('https://api.ixigua.com/vapp/danmaku/list/v1/'), true);
  assert.equal(xigua('https://api3-normal-c-hl.ixigua.com/vapp/danmaku/list/v1/'), true);
  assert.equal(xigua('https://api.ixigua.com.example.test/'), false);
  assert.equal(segmentDestinationValidator('local'), null);
});

test('DNS policy accepts global addresses and rejects special-use addresses', () => {
  for (const address of ['1.1.1.1', '2606:4700:4700::1111']) {
    assert.equal(isPublicSegmentAddress(address), true);
  }
  for (const address of ['127.0.0.1', '10.1.2.3', '100.64.0.1', '169.254.0.1', '::1', '::ffff:127.0.0.1', 'fc00::1', 'fe80::1', '2001:db8::1']) {
    assert.equal(isPublicSegmentAddress(address), false);
  }
});

test('the segment API rejects an unsupported destination without calling a source', async () => {
  await withMockFetch(() => assert.fail('no outgoing request expected'), async () => {
    const request = new Request('http://localhost/player/api/v2/segmentcomment', {
      method: 'POST',
      body: JSON.stringify({ type: 'qq', segment_start: 0, segment_end: 30, url: 'https://example.test/segment' }),
    });
    const response = await handleRequest(request, { TOKEN: 'player', LOG_LEVEL: 'error' }, 'vercel');
    assert.equal(response.status, 400);
  });
});

test('a verified segment request disables automatic redirects', async () => {
  Globals.init({ LOG_LEVEL: 'error' });
  const url = 'https://dm.video.qq.com/barrage/segment/example';
  await withMockFetch(async (target, options) => {
    assert.equal(target, url);
    assert.equal(options.redirect, 'error');
    return new Response('{"barrage_list":[]}');
  }, async () => {
    const result = await runWithHttpDestinationPolicy({ validate: segmentDestinationValidator('qq') }, () => httpGet(url));
    assert.deepEqual(result.data, { barrage_list: [] });
  });
});

test('title lookup only fetches supported video hosts', async () => {
  const unknown = 'https://example.test/?provider=qq.com';
  assert.equal(isSupportedVideoDestination(unknown), false);
  await withMockFetch(() => assert.fail('no title request expected'), async () => {
    assert.equal(await getPageTitle(unknown), unknown);
  });
});
