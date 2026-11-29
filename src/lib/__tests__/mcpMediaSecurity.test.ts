import { describe, expect, it } from 'vitest'
import { decodeMcpMediaBase64, detectMcpMedia, isPublicMcpMediaAddress, validateMcpMediaSource } from '../../../api/_mcpMedia'

describe('MCP media validation', () => {
  it('accepts only supported content signatures that match the requested media type', () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])
    expect(detectMcpMedia(jpeg, 'image')?.contentType).toBe('image/jpeg')
    expect(detectMcpMedia(jpeg, 'video')).toBeNull()
    expect(Array.from(decodeMcpMediaBase64(Buffer.from(jpeg).toString('base64'), 'image').bytes)).toEqual(Array.from(jpeg))
    expect(() => decodeMcpMediaBase64(Buffer.from('not an image').toString('base64'), 'image')).toThrow('unsupported')
  })

  it('blocks private and unapproved source hosts', () => {
    expect(isPublicMcpMediaAddress('8.8.8.8')).toBe(true)
    expect(isPublicMcpMediaAddress('127.0.0.1')).toBe(false)
    expect(isPublicMcpMediaAddress('10.1.2.3')).toBe(false)
    expect(isPublicMcpMediaAddress('::1')).toBe(false)
    expect(() => validateMcpMediaSource('https://images.example.test/a.jpg', [])).toThrow('not approved')
    expect(() => validateMcpMediaSource('https://127.0.0.1/a.jpg', ['127.0.0.1'])).toThrow('public HTTPS')
    expect(() => validateMcpMediaSource('https://images.example.test/a.jpg', ['images.example.test'])).not.toThrow()
  })
})
