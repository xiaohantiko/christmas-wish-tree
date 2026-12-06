export const MAX_PHOTOS = 30

const demos = ['冬日小猫', '雪夜灯火', '粉色挂饰', '山间小屋', '热可可', '圣诞广场']
  .map((name, index) => ({
    id: `demo-${index + 1}`,
    src: `./photos/${String(index + 1).padStart(2, '0')}.webp`,
    name,
  }))

const storeName = 'album'
const albumKey = 'photos'
const photoUrls = new Map()
let uploads
let database
let sessionOnly = false
let queue = Promise.resolve()

function withAlbum(operation) {
  const pending = queue.then(async () => {
    if (!uploads) await readAlbum()
    return operation()
  })
  queue = pending.catch(() => {})
  return pending
}

function openDatabase() {
  return new Promise((resolve) => {
    const request = globalThis.indexedDB?.open('christmas-photo-tree', 1)
    if (!request) {
      resolve(null)
      return
    }

    let blocked = false
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName)
    }
    request.onsuccess = () => {
      const connection = request.result
      if (blocked) connection.close()
      connection.onversionchange = () => {
        connection.close()
        if (database === connection) database = null
      }
      resolve(blocked ? null : connection)
    }
    request.onerror = () => resolve(null)
    request.onblocked = () => {
      blocked = true
      resolve(null)
    }
  })
}

async function readAlbum() {
  uploads = []
  try {
    database = await openDatabase()
    if (database) uploads = await accessStoredAlbum()
  } catch {
    sessionOnly = true
  }
}

function accessStoredAlbum(update) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, update ? 'readwrite' : 'readonly')
    const store = transaction.objectStore(storeName)
    const request = store.get(albumKey)
    let photos = []
    request.onsuccess = () => {
      const stored = request.result
      if (Array.isArray(stored)) {
        photos = stored.filter((photo) => photo &&
          typeof photo.id === 'string' && typeof photo.name === 'string' && photo.blob instanceof Blob,
        ).slice(0, MAX_PHOTOS)
      }
      if (update) {
        photos = update(photos)
        if (photos.length) store.put(photos, albumKey)
        else store.delete(albumKey)
      }
    }
    transaction.oncomplete = () => resolve(photos)
    transaction.onabort = () => reject(transaction.error || new Error('Album transaction interrupted'))
  })
}

function currentPhotos() {
  const ids = new Set(uploads.map(({ id }) => id))
  for (const [id, url] of photoUrls) {
    if (ids.has(id)) continue
    URL.revokeObjectURL(url)
    photoUrls.delete(id)
  }
  if (!uploads.length) return demos.map((photo) => ({ ...photo }))

  return uploads.map(({ id, name, blob }) => {
    if (!photoUrls.has(id)) photoUrls.set(id, URL.createObjectURL(blob))
    return { id, src: photoUrls.get(id), name }
  })
}

async function preparePhoto(file) {
  if (!(file instanceof Blob) || !file.size) return null

  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise((resolve, reject) => {
      image.onload = resolve
      image.onerror = reject
      image.src = source
    })

    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))

    const context = canvas.getContext('2d')
    if (!context) return null

    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const encoded = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.86))
    if (!encoded) return null

    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const name = file.name?.replace(/\.[^.]+$/, '').trim() || '我的照片'
    const blob = scale === 1 && file.type === 'image/webp' && file.size < encoded.size
      ? file.slice(0, file.size, file.type)
      : encoded
    return { id, name, blob }
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(source)
  }
}

export function loadPhotos() {
  return withAlbum(currentPhotos)
}

export function addPhotos(fileList) {
  const files = Array.from(fileList)
  return withAlbum(async () => {
    if (database && !sessionOnly) {
      try {
        uploads = await accessStoredAlbum()
      } catch {
        sessionOnly = true
      }
    }

    const accepted = []
    const remaining = MAX_PHOTOS - uploads.length
    for (const file of files) {
      if (accepted.length >= remaining) break
      const photo = await preparePhoto(file)
      if (photo) accepted.push(photo)
    }

    let added = 0
    if (accepted.length) {
      if (database && !sessionOnly) {
        try {
          uploads = await accessStoredAlbum((stored) => {
            added = Math.min(accepted.length, MAX_PHOTOS - stored.length)
            return [...stored, ...accepted.slice(0, added)]
          })
        } catch {
          sessionOnly = true
        }
      }
      if (!database || sessionOnly) {
        added = accepted.length
        uploads = [...uploads, ...accepted]
      }
    }

    return { photos: currentPhotos(), added, skipped: files.length - added, persistent: Boolean(database) && !sessionOnly }
  })
}

export function resetPhotos() {
  return withAlbum(async () => {
    if (database) await accessStoredAlbum(() => [])
    uploads = []
    sessionOnly = false
    return currentPhotos()
  })
}
