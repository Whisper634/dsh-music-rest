/**
 * 默认音频输出是不是耳机。
 *
 * 只看「当前默认输出设备」：外放（内置扬声器 / 显示器 / 蓝牙音箱）不算听歌，
 * 只有默认输出是耳机（3.5mm 耳机孔数据源 / 蓝牙耳机或头戴耳机 / USB 耳机）时才计时。
 * 数据来源是系统自带的 system_profiler（JSON），不读曲目、不依赖第三方工具。
 */
import { execFile } from 'node:child_process'

export const PROFILER_BIN = '/usr/sbin/system_profiler'

const HEADPHONE_WORDS = /(headphone|headset|earphone|earbuds?|earpods?|airpods?|in-ear|over-ear|on-ear|neckband|tws|耳机|耳機|头戴|頭戴|耳麦|耳麥|入耳|耳塞)/i
const SPEAKER_WORDS = /(speaker|soundbar|homepod|display|monitor|\btv\b|television|投影|电视|電視|扬声器|揚聲器|音箱|音响|音響|喇叭)/i

function runProfiler(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(
      PROFILER_BIN,
      args,
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (error, stdout) => {
        if (error) reject(error)
        else resolve(String(stdout || ''))
      }
    )
  })
}

function firstLine(error) {
  return String((error && error.message) || error || 'unknown error').split('\n')[0]
}

/** SPAudioDataType -json → 设备列表；无法解析时返回 null。 */
export function parseAudioProfiler(text) {
  let data
  try {
    data = typeof text === 'string' ? JSON.parse(text) : text
  } catch {
    return null
  }
  const groups = data && data.SPAudioDataType
  if (!Array.isArray(groups)) return null
  const devices = []
  for (const group of groups) {
    const items = group && Array.isArray(group._items) ? group._items : []
    for (const item of items) {
      if (!item || typeof item !== 'object') continue
      const flag = item.coreaudio_default_audio_output_device
      devices.push({
        name: String(item._name || ''),
        transport: String(item.coreaudio_device_transport || ''),
        source: String(item.coreaudio_output_source || ''),
        outputChannels: Number(item.coreaudio_device_output) || 0,
        isDefault: flag === 'spaudio_yes' || flag === 'yes' || flag === true,
      })
    }
  }
  return devices
}

/** 当前默认音频输出设备；没有就返回 null。 */
export function findDefaultOutput(devices) {
  if (!Array.isArray(devices)) return null
  return devices.find((device) => device && device.isDefault) || null
}

/** SPBluetoothDataType -json → 当前已连接蓝牙设备的 minorType 表 { 设备名: minorType }。 */
export function parseBluetoothProfiler(text) {
  let data
  try {
    data = typeof text === 'string' ? JSON.parse(text) : text
  } catch {
    return null
  }
  const groups = data && data.SPBluetoothDataType
  if (!Array.isArray(groups)) return null
  const connected = {}
  for (const group of groups) {
    const list = group && group.device_connected
    if (!Array.isArray(list)) continue
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue
      for (const [name, info] of Object.entries(entry)) {
        if (info && typeof info === 'object' && info.device_minorType) {
          connected[name] = String(info.device_minorType)
        }
      }
    }
  }
  return connected
}

function lookupBluetoothType(name, table) {
  if (!name || !table) return ''
  if (Object.prototype.hasOwnProperty.call(table, name)) return String(table[name] || '')
  const lower = name.toLowerCase()
  for (const [key, value] of Object.entries(table)) {
    const k = key.toLowerCase()
    if (k === lower || (k.length >= 3 && lower.includes(k)) || (lower.length >= 3 && k.includes(lower))) {
      return String(value || '')
    }
  }
  return ''
}

/**
 * 纯函数：判断默认输出设备是不是耳机。
 * @returns {{headphones: boolean, reason: string}}
 */
export function classifyAudio(device, bluetooth = {}) {
  if (!device) return { headphones: false, reason: 'no-output' }

  const name = String(device.name || '')
  const source = String(device.source || '')
  const transport = String(device.transport || '').toLowerCase()

  if (transport.includes('builtin')) {
    // 3.5mm 耳机孔插上后，内置输出设备的当前数据源（coreaudio_output_source）
    // 会从「内置扬声器」切成「耳机 / 外接耳机 / Headphones」，这是判断耳机孔最直接的字段。
    const currentSource = source || name
    return HEADPHONE_WORDS.test(currentSource)
      ? { headphones: true, reason: 'builtin-headphone-jack' }
      : { headphones: false, reason: 'builtin-speaker' }
  }

  const label = name + ' ' + source
  const namedHeadphone = HEADPHONE_WORDS.test(label)
  const namedSpeaker = SPEAKER_WORDS.test(label)
  // 名字里同时出现两种词（例如 “TWS Speaker”）时按外放处理，宁可少计时也不误提醒。
  if (namedSpeaker) return { headphones: false, reason: 'speaker-name' }
  if (namedHeadphone) return { headphones: true, reason: 'headphone-name' }

  if (transport.includes('bluetooth')) {
    // 很多蓝牙耳机名字里没有“耳机”（AirPods 有，但 SONY WH-1000XM5 没有）；
    // 系统蓝牙列表里的 device_minorType 会标 Headphones / Headset。
    const minorType = lookupBluetoothType(name, bluetooth) || lookupBluetoothType(source, bluetooth)
    if (/headphone|headset|earbud/i.test(minorType)) return { headphones: true, reason: 'bluetooth-headset' }
    if (/speaker/i.test(minorType)) return { headphones: false, reason: 'speaker-name' }
  }

  return { headphones: false, reason: 'not-headphone' }
}

/**
 * 读取系统当前默认音频输出并判断是否耳机。
 * ok=false 时调用方应冻结计时（与 pmset 失败同等处理），不要当作“没在听”。
 * @param {{timeoutMs?: number}} [options]
 * @returns {Promise<{ok: true, headphones: boolean, deviceName: string|null, transport: string|null, source: string|null, reason: string} | {ok: false, error: string}>}
 */
export async function detectHeadphones({ timeoutMs = 4000 } = {}) {
  try {
    const audioText = await runProfiler(['SPAudioDataType', '-json'], timeoutMs)
    const devices = parseAudioProfiler(audioText)
    if (!devices) return { ok: false, error: 'cannot parse SPAudioDataType' }
    const device = findDefaultOutput(devices)
    if (!device) {
      return { ok: true, headphones: false, deviceName: null, transport: null, source: null, reason: 'no-output' }
    }

    let bluetooth = {}
    const transport = device.transport.toLowerCase()
    const label = device.name + ' ' + device.source
    // 默认输出是蓝牙设备、且名字不足以一眼判断时才去读蓝牙列表，省一次调用。
    if (transport.includes('bluetooth') && !HEADPHONE_WORDS.test(label) && !SPEAKER_WORDS.test(label)) {
      try {
        const btText = await runProfiler(['SPBluetoothDataType', '-json'], timeoutMs)
        bluetooth = parseBluetoothProfiler(btText) || {}
      } catch {
        bluetooth = {}
      }
    }

    const verdict = classifyAudio(device, bluetooth)
    return {
      ok: true,
      headphones: verdict.headphones === true,
      deviceName: device.name || null,
      transport: device.transport || null,
      source: device.source || null,
      reason: verdict.reason,
    }
  } catch (error) {
    return { ok: false, error: firstLine(error) }
  }
}
