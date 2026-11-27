import { describe, expect, it, vi } from 'vitest'
import { Group, Mesh, MeshBasicMaterial } from 'three'
import { PodiumCourtNodeIndex } from './namedObjectIndex'

function sceneFixture({ model = false } = {}) {
  const root = new Group()
  const buildings = new Group()
  buildings.name = 'Buildings'
  const context = new Group()
  context.name = 'AboveGradeContext'
  const podium = new Group()
  podium.name = 'Podium'
  const wall = new Mesh()
  wall.name = 'CourtyardWall'
  const eave = new Mesh(undefined, new MeshBasicMaterial({ color: 'red' }))
  eave.name = 'PodiumEave'
  const columns = new Mesh()
  columns.name = 'PodiumArcadeColumns'
  podium.add(wall, eave, columns)
  context.add(podium)
  if (!model) {
    const parcel = new Mesh()
    parcel.name = 'Parcel'
    context.add(parcel)
  }
  buildings.add(context)
  root.add(buildings)
  let site: Group | Mesh
  if (model) {
    site = new Mesh()
  } else {
    site = new Group()
    const park = new Mesh()
    park.name = 'Park'
    site.add(park)
  }
  const siteContext = new Group()
  siteContext.add(site)
  root.add(siteContext)
  return { root, buildings, context, podium, eave, site, siteContext }
}

describe('PodiumCourtNodeIndex', () => {
  it('稳定帧只读边界缓存，不遍历全场景或调用 getObjectByName', () => {
    const fixture = sceneFixture()
    const traverse = vi.spyOn(fixture.root, 'traverse')
    const getObjectByName = vi.spyOn(fixture.root, 'getObjectByName')
    const leafListener = vi.spyOn(fixture.eave, 'addEventListener')
    const index = new PodiumCourtNodeIndex()

    index.sync(fixture.root)
    getObjectByName.mockClear()
    for (let frame = 0; frame < 120; frame++) {
      index.sync(fixture.root)
      expect(index.get('Podium')).toBe(fixture.podium)
      expect(index.get('PodiumEave')).toBe(fixture.eave)
      expect(index.get('Park')?.name).toBe('Park')
      expect(index.get('Parcel')?.name).toBe('Parcel')
    }

    expect(traverse).not.toHaveBeenCalled()
    expect(getObjectByName).not.toHaveBeenCalled()
    expect(leafListener).not.toHaveBeenCalled()
    index.dispose()
  })

  it('初始白模缺 Park/Parcel 后切回实景，并跟随同名节点和材质替换', () => {
    const fixture = sceneFixture({ model: true })
    const index = new PodiumCourtNodeIndex()
    index.sync(fixture.root)
    expect(index.get('Park')).toBeUndefined()
    expect(index.get('Parcel')).toBeUndefined()

    const unrelatedFloor = new Group()
    let nested = unrelatedFloor
    for (let depth = 0; depth < 20; depth++) {
      const child = new Group()
      nested.add(child)
      nested = child
    }
    const floorTraverse = vi.spyOn(unrelatedFloor, 'traverse')
    fixture.root.add(unrelatedFloor)
    fixture.root.remove(unrelatedFloor)
    expect(floorTraverse).not.toHaveBeenCalled()

    const parcel = new Mesh()
    parcel.name = 'Parcel'
    fixture.context.add(parcel)
    fixture.siteContext.remove(fixture.site)
    const site = new Group()
    const park = new Mesh()
    park.name = 'Park'
    site.add(park)
    fixture.siteContext.add(site)
    expect(index.get('Park')).toBe(park)
    expect(index.get('Parcel')).toBe(parcel)

    const replacement = new Mesh(undefined, new MeshBasicMaterial({ color: 'blue' }))
    replacement.name = 'PodiumEave'
    fixture.podium.remove(fixture.eave)
    fixture.podium.add(replacement)
    expect(index.get('PodiumEave')).toBe(replacement)
    const nextMaterial = new MeshBasicMaterial({ color: 'green' })
    replacement.material = nextMaterial
    expect((index.get('PodiumEave') as Mesh).material).toBe(nextMaterial)
    index.dispose()
  })

  it('宿主重挂与场景根切换时重建小边界索引', () => {
    const fixture = sceneFixture()
    const index = new PodiumCourtNodeIndex()
    index.sync(fixture.root)

    fixture.context.remove(fixture.podium)
    expect(index.get('Podium')).toBeUndefined()
    fixture.context.add(fixture.podium)
    expect(index.get('Podium')).toBe(fixture.podium)
    fixture.root.remove(fixture.buildings)
    expect(index.get('Podium')).toBeUndefined()
    fixture.root.add(fixture.buildings)
    expect(index.get('PodiumEave')).toBe(fixture.eave)

    const next = sceneFixture()
    index.sync(next.root)
    expect(index.get('Podium')).toBe(next.podium)
    expect(index.get('PodiumEave')).toBe(next.eave)
    index.dispose()
  })
})
