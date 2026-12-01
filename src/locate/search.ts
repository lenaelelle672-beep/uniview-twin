import type { TwinData } from '../types'
import { workstationIps } from './ref'

export interface WorkstationHit {
  deskId: string
  floorId: string
  personName: string
  pcIp: string
  phoneIp: string
  title: string
  subtitle: string
}

type SearchData = Pick<TwinData, 'desks' | 'people'>

interface DeskPeople {
  names: string[]
  employeeNos: string[]
}

function indexWorkstations({ desks, people }: SearchData) {
  const peopleByDesk = new Map<string, DeskPeople>()
  for (const person of people) {
    const row = peopleByDesk.get(person.deskId)
    const target = row ?? { names: [], employeeNos: [] }
    target.names.push(person.name)
    const employeeNo = person.employeeNo?.trim()
    if (employeeNo) target.employeeNos.push(employeeNo)
    if (!row) peopleByDesk.set(person.deskId, target)
  }

  const rows = []
  for (const { id: deskId, floorId, code } of desks) {
    let ips: ReturnType<typeof workstationIps>
    try {
      ips = workstationIps(floorId, deskId)
    } catch {
      continue
    }
    const seated = peopleByDesk.get(deskId)
    const personName = seated?.names.join('、') ?? '—'
    const employeeNo = seated?.employeeNos.join('、') ?? ''
    const official = code?.trim() ?? ''
    const label = official || deskId
    const fields = [deskId, personName, ips.pc, ips.phone, employeeNo]
    if (official && official.toLowerCase() !== deskId.toLowerCase()) fields.push(official)
    rows.push({ fields, lower: fields.map(field => field.toLowerCase()), floorId, label })
  }
  return rows.sort((a, b) => a.fields[0].localeCompare(b.fields[0], 'en'))
}

// 搜索框、工位描边和房间标签共用当前数据的索引。更换工位或人员列表后按需重建。
let index: (SearchData & { rows: ReturnType<typeof indexWorkstations> }) | undefined

export function searchWorkstations(data: SearchData, query: string, limit = 10): WorkstationHit[] {
  const needle = query.trim().toLowerCase()
  if (!needle || limit <= 0) return []
  if (index?.desks !== data.desks || index.people !== data.people) {
    index = { desks: data.desks, people: data.people, rows: indexWorkstations(data) }
  }

  // 每档按工位号有序，只保留调用方能显示的前 limit 项。
  const buckets: WorkstationHit[][] = [[], [], []]
  for (const { fields, lower, floorId, label } of index.rows) {
    let rank = 3
    let title = ''
    for (let i = 0; i < lower.length; i++) {
      const offset = lower[i].indexOf(needle)
      if (offset < 0) continue
      const score = lower[i] === needle ? 0 : offset === 0 ? 1 : 2
      if (score < rank) {
        rank = score
        title = fields[i]
        if (rank === 0) break
      }
    }
    if (rank === 3 || buckets[rank].length >= limit) continue
    const [deskId, personName, pcIp, phoneIp, employeeNo] = fields
    const tail = employeeNo || pcIp
    buckets[rank].push({ deskId, floorId, personName, pcIp, phoneIp, title, subtitle: `${label} · ${personName} · ${tail}` })
  }
  return buckets.flat().slice(0, limit)
}
