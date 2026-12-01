import { describe, expect, it } from 'vitest'
import { createMockData } from '../data/mockData'
import { buildExceptionRows, filterAlarmRows } from './alarmRows'
import { buildFocusDetail } from './focusDetail'

describe('告警详情', () => {
  it('点中的告警能还原工位、使用人和设备', () => {
    const data = createMockData()
    const row = filterAlarmRows(buildExceptionRows(data), { start: 'F10', end: 'F15' }, []).find((item) => item.deskId)
    expect(row?.deskId).toBeTruthy()
    const detail = buildFocusDetail(data, { deskId: row!.deskId, deviceId: row!.deviceId })
    expect(detail?.desk?.id).toBe(row!.deskId)
    expect(detail?.desk?.personName).not.toBe('—')
    expect(detail?.device).toMatchObject({
      id: row!.deviceId,
      status: 'alarm',
      statusLabel: '告警',
      time: row!.time,
      message: row!.message,
    })
  })

  it('工位详情透传工号，没有工号时不带该字段', () => {
    const data = createMockData()
    const desk = data.desks.find((item) => item.id === 'F12-54')
    expect(desk).toBeTruthy()
    const withNo = buildFocusDetail(
      {
        ...data,
        people: [{ id: 'p-a', deskId: 'F12-54', floorId: 'F12', name: '甲', employeeNo: 'E1001' }],
      },
      { deskId: 'F12-54', deviceId: null },
    )
    expect(withNo?.desk).toMatchObject({ id: 'F12-54', personName: '甲', employeeNo: 'E1001' })

    const withoutNo = buildFocusDetail(
      {
        ...data,
        people: [{ id: 'p-b', deskId: 'F12-54', floorId: 'F12', name: '乙' }],
      },
      { deskId: 'F12-54', deviceId: null },
    )
    expect(withoutNo?.desk?.personName).toBe('乙')
    expect(withoutNo?.desk).not.toHaveProperty('employeeNo')
    expect(withoutNo?.desk?.id).toBe('F12-54')
    expect(withoutNo?.desk).not.toHaveProperty('code')
  })

  it('工位详情透传官方编码，没有编码时不带该字段、id 仍是 CAD 号', () => {
    const data = createMockData()
    const coded = data.desks.map((item) => (item.id === 'F12-54' ? { ...item, code: '12-54' } : item))
    const withCode = buildFocusDetail(
      { ...data, desks: coded },
      { deskId: 'F12-54', deviceId: null },
    )
    expect(withCode?.desk).toMatchObject({ id: 'F12-54', code: '12-54' })

    const withoutCode = buildFocusDetail(data, { deskId: 'F12-54', deviceId: null })
    expect(withoutCode?.desk?.id).toBe('F12-54')
    expect(withoutCode?.desk).not.toHaveProperty('code')
  })

  it('没有工位的设备只给出设备信息', () => {
    const data = createMockData()
    const camera = data.devices.find((device) => device.status === 'alarm' && !device.deskId)
    expect(camera).toBeTruthy()
    const detail = buildFocusDetail(data, { deskId: null, deviceId: camera!.id })
    expect(detail?.desk).toBeNull()
    expect(detail?.device?.id).toBe(camera!.id)
  })
})
