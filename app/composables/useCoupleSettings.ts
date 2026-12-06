export type CoupleFeatureKey = 'heartAi' | 'locationSharing' | 'audioCall' | 'videoCall' | 'liveMic'
export type CoupleFeatureSettings = Record<CoupleFeatureKey, boolean>

type CoupleSettingsRow = { cover_path?: string | null; feature_settings?: Partial<CoupleFeatureSettings> | null }

const defaultFeatures: CoupleFeatureSettings = {
  heartAi: false,
  locationSharing: false,
  audioCall: false,
  videoCall: false,
  liveMic: false,
}
const features = ref<CoupleFeatureSettings>({ ...defaultFeatures })
const coverPath = ref('')
const settingsSyncAvailable = ref<boolean | null>(null)
let loadedCoupleId = ''
let settingsChannel: any = null
let settingsChannelCoupleId = ''

function normalizeFeatures(value?: Partial<CoupleFeatureSettings> | null): CoupleFeatureSettings {
  return {
    heartAi: value?.heartAi === true,
    locationSharing: value?.locationSharing === true,
    audioCall: value?.audioCall === true,
    videoCall: value?.videoCall === true,
    liveMic: value?.liveMic === true,
  }
}

function settingsStorageKey(coupleId: string) { return `couple-space-settings:${coupleId}` }

function readLocalSettings(coupleId: string): CoupleSettingsRow {
  if (!import.meta.client) return {}
  try {
    return JSON.parse(localStorage.getItem(settingsStorageKey(coupleId)) || '{}') as CoupleSettingsRow
  } catch {
    return {}
  }
}

function writeLocalSettings(coupleId: string, patch: Record<string, unknown>) {
  const current = readLocalSettings(coupleId)
  localStorage.setItem(settingsStorageKey(coupleId), JSON.stringify({ ...current, ...patch }))
}

function isMissingSettingsColumns(error: { code?: string; message?: string }) {
  const message = error.message || ''
  return error.code === 'PGRST204'
    || error.code === '42703'
    || ((message.includes('cover_path') || message.includes('feature_settings'))
      && /schema cache|does not exist|not found/i.test(message))
}

function applyRow(row: CoupleSettingsRow, coupleId: string) {
  coverPath.value = String(row.cover_path || '')
  features.value = normalizeFeatures(row.feature_settings)
  loadedCoupleId = coupleId
}

export function useCoupleSettings() {
  const { $supabase } = useNuxtApp()
  const { profile, demoMode } = useCoupleAuth()

  async function load(force = false) {
    const coupleId = profile.value?.coupleId || ''
    if (!coupleId) {
      coverPath.value = ''
      features.value = { ...defaultFeatures }
      settingsSyncAvailable.value = null
      loadedCoupleId = ''
      return
    }
    if (!force && loadedCoupleId === coupleId) return

    if (!$supabase || demoMode.value) {
      settingsSyncAvailable.value = null
      applyRow(readLocalSettings(coupleId), coupleId)
      return
    }

    const { data, error } = await $supabase
      .from('couples')
      .select('cover_path, feature_settings')
      .eq('id', coupleId)
      .maybeSingle()
    if (error) {
      if (!isMissingSettingsColumns(error)) throw error
      settingsSyncAvailable.value = false
      applyRow(readLocalSettings(coupleId), coupleId)
      return
    }
    settingsSyncAvailable.value = true
    applyRow((data || {}) as CoupleSettingsRow, coupleId)
  }

  async function persist(patch: Record<string, unknown>) {
    const coupleId = profile.value?.coupleId || ''
    if (!coupleId) throw new Error('情侣空间尚未准备好，请稍后重试')

    if (!$supabase || demoMode.value || settingsSyncAvailable.value === false) {
      writeLocalSettings(coupleId, patch)
      return
    }

    const { error } = await $supabase.from('couples').update(patch).eq('id', coupleId)
    if (error) {
      if (!isMissingSettingsColumns(error)) throw error
      settingsSyncAvailable.value = false
      writeLocalSettings(coupleId, patch)
      return
    }
    settingsSyncAvailable.value = true
  }

  async function setFeature(key: CoupleFeatureKey, enabled: boolean) {
    const previous = features.value
    features.value = { ...previous, [key]: enabled }
    try {
      await persist({ feature_settings: features.value })
    } catch (error) {
      features.value = previous
      throw error
    }
  }

  async function setCoverPath(path: string) {
    const previous = coverPath.value
    coverPath.value = path
    try {
      await persist({ cover_path: path || null })
    } catch (error) {
      coverPath.value = previous
      throw error
    }
  }

  async function subscribe() {
    const coupleId = profile.value?.coupleId || ''
    if (!$supabase || !coupleId || demoMode.value || settingsSyncAvailable.value === false) return
    if (settingsChannel && settingsChannelCoupleId === coupleId) return
    if (settingsChannel) await disconnect()
    settingsChannelCoupleId = coupleId
    settingsChannel = $supabase
      .channel(`couple-settings:${coupleId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'couples', filter: `id=eq.${coupleId}` }, (payload: { new?: CoupleSettingsRow }) => {
        if (payload.new) applyRow(payload.new, coupleId)
      })
      .subscribe()
  }

  async function disconnect() {
    if (settingsChannel && $supabase) await $supabase.removeChannel(settingsChannel)
    settingsChannel = null
    settingsChannelCoupleId = ''
  }

  return { features, coverPath, settingsSyncAvailable, load, setFeature, setCoverPath, subscribe, disconnect }
}
