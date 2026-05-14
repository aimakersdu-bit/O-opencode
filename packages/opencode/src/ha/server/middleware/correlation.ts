export namespace CorrelationId {
  const HEADER = "X-Correlation-ID"
  const MAX_LENGTH = 256

  function isValidCorrelationId(value: string): boolean {
    if (value.length < 1 || value.length > MAX_LENGTH) return false
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i)
      if (code < 32 || code > 126) return false
    }
    return true
  }

  export function middleware(req: Request): { id: string; response: (res: Response) => Response } {
    const header = req.headers.get(HEADER)
    const id =
      header && header.trim().length > 0 && isValidCorrelationId(header)
        ? header
        : crypto.randomUUID()

    return {
      id,
      response: (res: Response) => {
        const newRes = new Response(res.body, res)
        newRes.headers.set(HEADER, id)
        return newRes
      },
    }
  }
}
