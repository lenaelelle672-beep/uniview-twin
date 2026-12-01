import { describe, expect, it } from 'vitest'
import { createMockData } from '../data/mockData'
import { invalidPosMessage, resolveWorkstationRef, workstationIps } from './ref'
import { searchWorkstations } from './search'

describe('工位搜索', () => {
  const data = createMockData()

  it('按人名、工位号和 IP 模糊匹配，最多 10 条', () => {
    const person = data.people.find((item) => item.deskId === 'F12-66')
    expect(person).toBeTruthy()
    const byName = searchWorkstations(data, person!.name)
    expect(byName.length).toBeGreaterThan(0)
    expect(byName.length).toBeLessThanOrEqual(10)
    expect(byName.some((hit) => hit.deskId === 'F12-66' && hit.personName === person!.name)).toBe(true)

    const byDesk = searchWorkstations(data, 'f12-66')
    expect(byDesk[0]?.deskId).toBe('F12-66')

    const ips = workstationIps('F12', 'F12-66')
    expect(ips.pc).toBe('10.12.0.66')
    const byIp = searchWorkstations(data, ips.pc)
    expect(byIp[0]).toMatchObject({ deskId: 'F12-66', floorId: 'F12', pcIp: ips.pc })

    expect(byIp[0].subtitle).toContain('F12-66')

    const fuzzy = searchWorkstations(data, '10.12.0.6')
    expect(fuzzy.length).toBeLessThanOrEqual(10)
    expect(fuzzy.some((hit) => hit.deskId === 'F12-66')).toBe(true)
    expect(searchWorkstations(data, '   ')).toEqual([])
  })

  it('候选项已满时仍保留后面的精确命中，同档按工位编号排序', () => {
    const desks = ['F12-3', 'F12-2', 'F12-1'].map(id => data.desks.find(desk => desk.id === id)!)
    const people = ['abc', 'abcd', 'xabc'].map((name, i) => ({
      ...data.people[0], name, deskId: desks[i].id,
    }))
    expect(searchWorkstations({ desks, people }, 'ABC', 2).map(hit => hit.deskId)).toEqual(['F12-3', 'F12-2'])
    expect(searchWorkstations({ desks, people }, 'F12', 2).map(hit => hit.deskId)).toEqual(['F12-1', 'F12-2'])
    const renamed = [{ ...people[2], name: 'abc' }]
    expect(searchWorkstations({ desks, people: renamed }, 'abc', 1)[0]?.deskId).toBe('F12-1')
    expect(searchWorkstations({ desks: desks.slice(0, 2), people: renamed }, 'abc')).toEqual([])
  })

  it('按工号精确、前缀、包含排序，副标题带工号', () => {
    const desks = ['F12-3', 'F12-2', 'F12-1'].map((id) => data.desks.find((desk) => desk.id === id)!)
    const people = [
      { ...data.people[0], name: '甲', deskId: desks[0].id, employeeNo: 'E1001' },
      { ...data.people[0], name: '乙', deskId: desks[1].id, employeeNo: 'E100' },
      { ...data.people[0], name: '丙', deskId: desks[2].id, employeeNo: 'XE1001Y' },
    ]

    const hits = searchWorkstations({ desks, people }, 'E1001')
    expect(hits.map((hit) => hit.deskId)).toEqual(['F12-3', 'F12-1'])
    expect(hits[0]).toMatchObject({
      title: 'E1001',
      subtitle: 'F12-3 · 甲 · E1001',
      personName: '甲',
    })
    expect(hits[1].subtitle).toBe('F12-1 · 丙 · XE1001Y')

    const prefix = searchWorkstations({ desks, people }, 'E100')
    expect(prefix.map((hit) => hit.deskId)).toEqual(['F12-2', 'F12-3', 'F12-1'])
    expect(prefix[0].title).toBe('E100')
  })

  it('没有工号时副标题仍回到电脑 IP，不以分隔符结尾', () => {
    const desk = data.desks.find((item) => item.id === 'F12-66')!
    const person = { ...data.people.find((item) => item.deskId === 'F12-66')!, employeeNo: '' }
    const hits = searchWorkstations({ desks: [desk], people: [person] }, person.name)
    expect(hits).toHaveLength(1)
    expect(hits[0].subtitle).toBe(`F12-66 · ${person.name} · 10.12.0.66`)
    expect(hits[0].subtitle.endsWith('· ')).toBe(false)
  })

  it('按官方工位编码搜索，副标题用编码而不是 CAD 号', () => {
    const desk = { ...data.desks.find((item) => item.id === 'F12-183')!, code: '12-54' }
    const people = [{ ...data.people[0], name: '甲', deskId: desk.id, employeeNo: 'E2001' }]
    const hits = searchWorkstations({ desks: [desk], people }, '12-54')
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({
      deskId: 'F12-183',
      floorId: 'F12',
      personName: '甲',
      title: '12-54',
      subtitle: '12-54 · 甲 · E2001',
    })
  })

  it('非法工位号不能解析，合法编号能落到本层工位数', () => {
    expect(resolveWorkstationRef('F99-1')).toBeNull()
    expect(resolveWorkstationRef('F12-0')).toBeNull()
    expect(resolveWorkstationRef('F12-185')).toBeNull()
    expect(resolveWorkstationRef('F12-101')).toEqual({ floorId: 'F12', deskId: 'F12-101', index: 101 })
    expect(resolveWorkstationRef('F12-66')).toEqual({ floorId: 'F12', deskId: 'F12-66', index: 66 })
    expect(resolveWorkstationRef('B1-8')).toEqual({ floorId: 'B1', deskId: 'B1-8', index: 8 })
    expect(invalidPosMessage('F99-1')).toContain('找不到工位 F99-1')
  })
})
