/**
 * 只有明确写着「no drawing, copied from …」的楼层才列在这里。
 * 没命中不等于承诺有原图；这里只负责给复用层加上不能省略的用户提示。
 */
export const REFERENCE_LAYOUT_FLOORS = {
  F9: 'F13',
  F10: 'F13',
  F11: 'F13',
  F22: 'F13',
} as const

export function referenceLayoutFloor(floorId: string): string | null {
  return REFERENCE_LAYOUT_FLOORS[floorId as keyof typeof REFERENCE_LAYOUT_FLOORS] ?? null
}
