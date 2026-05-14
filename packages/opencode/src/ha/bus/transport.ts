export namespace BusTransport {
  export interface Event {
    type: string
    properties: unknown
    eventId: string
    nodeId: string
  }

  export interface Transport {
    publish(event: Event): Promise<void>
    subscribe(handler: (event: Event) => void): void
    unsubscribe(): Promise<void>
    isConnected(): boolean
  }
}
