import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyAudio,
  findDefaultOutput,
  parseAudioProfiler,
  parseBluetoothProfiler,
} from '../lib/audio.js'

const SPEAKER_ITEM = {
  _name: 'MacBook Air扬声器',
  coreaudio_default_audio_output_device: 'spaudio_yes',
  coreaudio_device_transport: 'coreaudio_device_type_builtin',
  coreaudio_device_output: 2,
  coreaudio_output_source: 'MacBook Air扬声器',
}
const MIC_ITEM = {
  _name: 'MacBook Air麦克风',
  coreaudio_device_transport: 'coreaudio_device_type_builtin',
  coreaudio_device_input: 1,
  coreaudio_input_source: 'MacBook Air麦克风',
}

test('parseAudioProfiler reads the default output device and its transport/source', () => {
  const devices = parseAudioProfiler(JSON.stringify({ SPAudioDataType: [{ _items: [MIC_ITEM, SPEAKER_ITEM] }] }))
  assert.equal(devices.length, 2)
  const out = findDefaultOutput(devices)
  assert.equal(out.name, 'MacBook Air扬声器')
  assert.equal(out.transport, 'coreaudio_device_type_builtin')
  assert.equal(out.source, 'MacBook Air扬声器')
  assert.equal(out.isDefault, true)
  assert.equal(findDefaultOutput(devices.filter((d) => !d.isDefault)), null)
  assert.equal(parseAudioProfiler('not json'), null)
  assert.equal(parseAudioProfiler('{"SPAudioDataType":[]}').length, 0)
})

test('built-in output counts as headphones only when its active source is the headphone jack', () => {
  const speaker = {
    name: 'MacBook Air扬声器',
    transport: 'coreaudio_device_type_builtin',
    source: 'MacBook Air扬声器',
  }
  assert.deepEqual(classifyAudio(speaker), { headphones: false, reason: 'builtin-speaker' })

  // 3.5mm 耳机插上后，同一个内置设备的输出数据源会切成「外接耳机 / Headphones」。
  assert.deepEqual(classifyAudio({ ...speaker, source: '外接耳机' }), {
    headphones: true,
    reason: 'builtin-headphone-jack',
  })
  assert.deepEqual(classifyAudio({ ...speaker, source: 'Headphones' }), {
    headphones: true,
    reason: 'builtin-headphone-jack',
  })
})

test('bluetooth devices are headphones by name or by the connected device minorType', () => {
  const bt = { name: 'WH-1000XM5', transport: 'coreaudio_device_type_bluetooth', source: '' }
  assert.equal(classifyAudio(bt, {}).headphones, false)
  assert.deepEqual(classifyAudio(bt, { 'WH-1000XM5': 'Headphones' }), {
    headphones: true,
    reason: 'bluetooth-headset',
  })
  assert.equal(classifyAudio({ ...bt, name: 'AirPods Pro' }, {}).headphones, true)
  assert.equal(classifyAudio({ ...bt, name: 'JBL Flip 6' }, { 'JBL Flip 6': 'Speaker' }).headphones, false)
  // 名字带“耳机”的蓝牙设备直接算耳机，即使蓝牙列表里查不到。
  assert.equal(classifyAudio({ ...bt, name: '我的蓝牙耳机' }, {}).headphones, true)
  // 名字里带 Speaker/Display 的默认输出永远不算耳机。
  assert.equal(classifyAudio({ name: 'Bose SoundLink Speaker', transport: 'coreaudio_device_type_usb', source: '' }).headphones, false)
  assert.equal(classifyAudio({ name: 'Studio Display', transport: 'coreaudio_device_type_virtual', source: '' }).headphones, false)
})

test('USB / virtual outputs only count when they identify as headphones', () => {
  assert.equal(classifyAudio({ name: 'USB Audio Device', transport: 'coreaudio_device_type_usb', source: '' }).headphones, false)
  assert.equal(
    classifyAudio({ name: 'Sennheiser USB Headset', transport: 'coreaudio_device_type_usb', source: '' }).headphones,
    true
  )
  assert.equal(classifyAudio(null).headphones, false)
  assert.deepEqual(classifyAudio(null), { headphones: false, reason: 'no-output' })
})

test('parseBluetoothProfiler maps connected devices to their minorType', () => {
  const json = {
    SPBluetoothDataType: [
      {
        device_connected: [
          { '测试用 AirPods': { device_minorType: 'Headphones', device_connected: 'attrib_yes' } },
          { '测试用 iPhone': { device_connected: 'attrib_yes' } },
        ],
        device_not_connected: [{ 'MOONDROP EDGE': { device_minorType: 'Headset' } }],
      },
    ],
  }
  assert.deepEqual(parseBluetoothProfiler(JSON.stringify(json)), { '测试用 AirPods': 'Headphones' })
  assert.equal(parseBluetoothProfiler('garbage'), null)
})

test('bluetooth name lookup normalizes whitespace/case but never fuzzy-matches a substring', () => {
  const bt = { transport: 'coreaudio_device_type_bluetooth', source: '' }
  assert.equal(classifyAudio({ ...bt, name: '  wh-1000xm5  ' }, { 'WH-1000XM5': 'Headset' }).headphones, true)
  assert.equal(classifyAudio({ ...bt, name: 'WH-1000XM5' }, { 'wh-1000xm5': 'Headset' }).headphones, true)
  // 旧实现会把 “WH-1000XM5 Ultra” 模糊匹配到 “WH-1000XM5”；现在必须找不到。
  assert.equal(classifyAudio({ ...bt, name: 'WH-1000XM5 Ultra' }, { 'WH-1000XM5': 'Headset' }).headphones, false)
  assert.equal(classifyAudio({ ...bt, name: 'A' }, { 'A B': 'Headset' }).headphones, false)
})

test('ambiguous names favour the speaker, and Earpods/neckband/TWS names are recognised', () => {
  assert.deepEqual(
    classifyAudio({ name: 'TWS Speaker', transport: 'coreaudio_device_type_bluetooth', source: '' }),
    { headphones: false, reason: 'speaker-name' }
  )
  assert.equal(classifyAudio({ name: 'Apple EarPods', transport: 'coreaudio_device_type_usb', source: '' }).headphones, true)
  assert.equal(classifyAudio({ name: 'Sony Neckband', transport: 'coreaudio_device_type_bluetooth', source: '' }).headphones, true)
})
