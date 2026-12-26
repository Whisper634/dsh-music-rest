import test from 'node:test'
import assert from 'node:assert/strict'
import { isAllowedOrigin, isLoopbackHostname, isLoopbackRequest } from '../index.js'

test('loopback hostnames are matched literally, never by substring', () => {
  for (const good of [
    'localhost',
    'LOCALHOST:61672',
    '127.0.0.1',
    '127.0.0.1:8080',
    '127.42.7.9',
    'ui.localhost:1234',
    '::1',
    '[::1]',
    '[::1]:61672',
  ]) {
    assert.equal(isLoopbackHostname(good), true, good)
  }
  for (const bad of [
    '',
    null,
    'example.com',
    'localhost.example.com',
    '127.0.0.1.example.com',
    '127.0.0.256',
    '128.0.0.1',
    '10.0.0.1',
    '[::2]',
    '::1:80',
  ]) {
    assert.equal(isLoopbackHostname(bad), false, String(bad))
  }
})

test('cross-site browser Origins are rejected while local ones are allowed', () => {
  const withOrigin = (origin) => ({ headers: { origin } })
  assert.equal(isAllowedOrigin(withOrigin(undefined)), true)
  assert.equal(isAllowedOrigin(withOrigin('http://localhost:61672')), true)
  assert.equal(isAllowedOrigin(withOrigin('https://127.0.0.1:1234')), true)
  assert.equal(isAllowedOrigin(withOrigin('http://[::1]:61672')), true)
  assert.equal(isAllowedOrigin(withOrigin('https://evil.example')), false)
  assert.equal(isAllowedOrigin(withOrigin('http://localhost.evil.example')), false)
  assert.equal(isAllowedOrigin(withOrigin('file:///tmp/page.html')), false)
  assert.equal(isAllowedOrigin(withOrigin('null')), false)
  assert.equal(isAllowedOrigin(withOrigin('not a url')), false)
})

test('the ack/state routes accept loopback requests only', () => {
  const local = { headers: { host: 'localhost:61672' }, socket: { remoteAddress: '127.0.0.1' } }
  assert.equal(isLoopbackRequest(local), true)
  assert.equal(isLoopbackRequest({ ...local, headers: { host: 'localhost:61672', origin: 'http://localhost:61672' } }), true)
  assert.equal(isLoopbackRequest({ headers: { host: '[::1]:61672' }, socket: { remoteAddress: '::1' } }), true)
  assert.equal(
    isLoopbackRequest({ headers: new Headers({ host: '127.0.0.1:61672' }), socket: { remoteAddress: '::ffff:127.0.0.1' } }),
    true
  )
  assert.equal(isLoopbackRequest({ ...local, headers: { host: 'localhost:61672', origin: 'https://evil.example' } }), false)
  assert.equal(isLoopbackRequest({ ...local, socket: { remoteAddress: '192.168.1.8' } }), false)
  assert.equal(isLoopbackRequest({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }), false)
  assert.equal(isLoopbackRequest({ headers: { host: 'example.com' } }), false)
  assert.equal(isLoopbackRequest(null), false)
})
