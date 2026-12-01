import { describe, expect, it } from 'vitest'
import { searchWorkstations } from '../locate/search'
import { validateTwinData } from './validate'

const floor = {
  id: 'F12',
  name: '十二层',
  level: 12,
  elevation: 48,
  height: 4,
}

const desk = { id: 'F12-54', floorId: 'F12', index: 54, zone: 'tower' }

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    floors: [floor],
    desks: [desk],
    devices: [],
    people: [],
    alarms: [],
    ...overrides,
  }
}

describe('validateTwinData 工号与通用资产', () => {
  it('透传 other 类型以及非空的 typeName、name、assetNo', () => {
    const data = validateTwinData(
      snapshot({
        devices: [
          {
            id: 'a100',
            floorId: 'F12',
            deskId: 'F12-54',
            type: 'other',
            typeName: '办公家具',
            name: '会议桌',
            assetNo: 'ZC-100',
            status: 'idle',
            zone: 'tower',
            ignored: 'drop-me',
          },
        ],
      }),
    )

    expect(data.devices).toEqual([
      {
        id: 'a100',
        floorId: 'F12',
        deskId: 'F12-54',
        type: 'other',
        typeName: '办公家具',
        name: '会议桌',
        assetNo: 'ZC-100',
        status: 'idle',
        zone: 'tower',
      },
    ])
  })

  it('typeName、name、assetNo 缺省或空字符串时不带这些字段', () => {
    const data = validateTwinData(
      snapshot({
        devices: [
          {
            id: 'a101',
            floorId: 'F12',
            deskId: 'F12-54',
            type: 'pc',
            typeName: '',
            name: '   ',
            assetNo: '',
            status: 'online',
            zone: 'tower',
          },
        ],
      }),
    )

    expect(data.devices[0]).toEqual({
      id: 'a101',
      floorId: 'F12',
      deskId: 'F12-54',
      type: 'pc',
      status: 'online',
      zone: 'tower',
    })
    expect(data.devices[0]).not.toHaveProperty('typeName')
    expect(data.devices[0]).not.toHaveProperty('name')
    expect(data.devices[0]).not.toHaveProperty('assetNo')
  })

  it('人员非空工号才透传，空字符串和缺省都不带 employeeNo', () => {
    const data = validateTwinData(
      snapshot({
        people: [
          { id: 'p1', deskId: 'F12-54', floorId: 'F12', name: '甲', employeeNo: 'E1001' },
          { id: 'p2', deskId: 'F12-54', floorId: 'F12', name: '乙', employeeNo: '' },
          { id: 'p3', deskId: 'F12-54', floorId: 'F12', name: '丙' },
        ],
      }),
    )

    expect(data.people).toEqual([
      { id: 'p1', deskId: 'F12-54', floorId: 'F12', name: '甲', employeeNo: 'E1001' },
      { id: 'p2', deskId: 'F12-54', floorId: 'F12', name: '乙' },
      { id: 'p3', deskId: 'F12-54', floorId: 'F12', name: '丙' },
    ])
  })

  it('最小快照能通过校验，并按工号搜到 F12-54', () => {
    const raw = {
      floors: [floor, { id: 'F11', name: '十一层', level: 11, elevation: 44, height: 4 }],
      desks: [desk, { id: 'F11-1', floorId: 'F11', index: 1, zone: 'tower' }],
      devices: [
        {
          id: 'a200',
          floorId: 'F12',
          deskId: 'F12-54',
          type: 'other',
          typeName: '办公家具',
          name: '文件柜',
          assetNo: 'ZC-200',
          status: 'online',
          zone: 'tower',
        },
        {
          id: 'a201',
          floorId: 'F12',
          deskId: 'F12-54',
          type: 'pc',
          status: 'idle',
          zone: 'tower',
        },
      ],
      people: [
        { id: 'p-seat', deskId: 'F12-54', floorId: 'F12', name: '甲', employeeNo: 'E2001' },
        { id: 'p-blank', deskId: 'F11-1', floorId: 'F11', name: '乙', employeeNo: '' },
      ],
      alarms: [],
    }

    const data = validateTwinData(raw)
    expect(data.devices.find((device) => device.id === 'a200')).toMatchObject({
      type: 'other',
      typeName: '办公家具',
      name: '文件柜',
      assetNo: 'ZC-200',
    })
    expect(data.people.find((person) => person.id === 'p-blank')).not.toHaveProperty('employeeNo')

    const hits = searchWorkstations(data, 'E2001')
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({
      deskId: 'F12-54',
      floorId: 'F12',
      personName: '甲',
      title: 'E2001',
      subtitle: 'F12-54 · 甲 · E2001',
    })
    expect(searchWorkstations(data, '乙')[0]?.subtitle).toBe('F11-1 · 乙 · 10.11.0.1')
  })

  it('工位官方编码是非空字符串才透传，null 拒绝，空串不带', () => {
    const withCode = validateTwinData(snapshot({ desks: [{ ...desk, code: '12-54' }] }))
    expect(withCode.desks[0]).toMatchObject({ id: 'F12-54', code: '12-54' })

    const blank = validateTwinData(snapshot({ desks: [{ ...desk, code: '  ' }] }))
    expect(blank.desks[0]).not.toHaveProperty('code')

    const absent = validateTwinData(snapshot())
    expect(absent.desks[0]).not.toHaveProperty('code')

    expect(() => validateTwinData(snapshot({ desks: [{ ...desk, code: null }] }))).toThrow(/desks\[0\]\.code/)
  })

  it('不认识的设备类型仍然报错', () => {
    expect(() =>
      validateTwinData(
        snapshot({
          devices: [
            { id: 'a102', floorId: 'F12', type: 'furniture', status: 'idle', zone: 'tower' },
          ],
        }),
      ),
    ).toThrow(/devices\[0\]\.type/)
  })
})
