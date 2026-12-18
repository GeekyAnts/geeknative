import React, { useEffect, useRef } from 'react'
import { ensureElement } from './plugin.js'

/**
 * Plays the source stored by `videoPlugin`.
 * Logic loads and controls it through `geeknative_video`.
 */
export function VideoView() {
  const ref = useRef(null)

  useEffect(() => {
    const node = ref.current
    const video = ensureElement()
    if (!node || !video) return undefined
    video.style.width = '100%'
    video.style.height = '100%'
    video.style.background = '#000'
    node.appendChild(video)
    return () => {
      if (video.parentNode === node) node.removeChild(video)
    }
  }, [])

  return React.createElement('div', {
    ref,
    role: 'group',
    'aria-label': 'Video',
    style: { width: '100%', height: '100%', minHeight: 180, background: '#000' },
  })
}

export { videoPlugin } from './plugin.js'
