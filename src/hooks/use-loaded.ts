'use client'

import { useEffect, useState } from 'react'

/** Loads once per key. null while waiting, `otherwise` if it failed. */
export function useLoaded<T>(key: string, load: () => PromiseLike<T>, otherwise: T): T | null {
  const [state, setState] = useState<{ key: string; value: T } | null>(null)
  useEffect(() => {
    let live = true
    Promise.resolve(load()).then(
      (value) => live && setState({ key, value }),
      () => live && setState({ key, value: otherwise })
    )
    return () => {
      live = false
    }
    // The key says what is loaded
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state?.key === key ? state.value : null
}
