type Challenge = {action: string; signal?: AbortSignal; resolve: (token: string) => void; reject: (error: unknown) => void}
let subscriber: ((challenge: Challenge) => void) | undefined

export function subscribeChallenges(receive: (challenge: Challenge) => void) {
  subscriber = receive
  return () => { if (subscriber === receive) subscriber = undefined }
}

export function getChallengeToken(action: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) return Promise.reject(signal.reason)
  return new Promise((resolve, reject) => {
    if (!subscriber) {reject(new Error('Security verification is unavailable. Refresh the page and try again.')); return}
    const cleanup = () => signal?.removeEventListener('abort', abort)
    const challenge: Challenge = {
      action, signal,
      resolve: token => { cleanup(); resolve(token) },
      reject: error => { cleanup(); reject(error) },
    }
    const abort = () => challenge.reject(signal?.reason)
    signal?.addEventListener('abort', abort, {once:true})
    subscriber(challenge)
  })
}
