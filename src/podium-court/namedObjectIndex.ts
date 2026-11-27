import { Object3D } from 'three/src/core/Object3D.js'

export const PODIUM_COURT_NODE_NAMES = [
  'Park',
  'CourtyardWall',
  'PodiumEave',
  'Parcel',
  'PodiumArcadeColumns',
  'Podium',
] as const

export type PodiumCourtNodeName = (typeof PODIUM_COURT_NODE_NAMES)[number]

const PODIUM_CHILD_NAMES = new Set<PodiumCourtNodeName>([
  'CourtyardWall',
  'PodiumEave',
  'PodiumArcadeColumns',
])

function namedChild(parent: Object3D | null, name: string): Object3D | undefined {
  return parent?.children.find((child) => child.name === name)
}

/**
 * Indexes only the fixed overview boundaries used by PodiumCourtDetail:
 * Scene > Buildings > AboveGradeContext > Podium/Parcel and Scene > Site > Park.
 * Stable frames are map reads; only these five small hosts receive listeners.
 */
export class PodiumCourtNodeIndex {
  private readonly nodes = new Map<PodiumCourtNodeName, Object3D>()
  private readonly watched = new Set<Object3D>()
  private root: Object3D | null = null
  private buildings: Object3D | null = null
  private context: Object3D | null = null
  private podium: Object3D | null = null
  private site: Object3D | null = null

  sync(root: Object3D): void {
    if (this.root === root) return
    this.releaseWatchers()
    this.nodes.clear()
    this.root = root
    this.buildings = null
    this.context = null
    this.podium = null
    this.site = null
    this.watch(root)
    this.refreshBuildings()
    this.refreshSite()
  }

  get(name: PodiumCourtNodeName): Object3D | undefined {
    const node = this.nodes.get(name)
    if (!node) return undefined
    if (this.isCurrent(name, node)) return node
    this.refreshNode(name)
    return this.nodes.get(name)
  }

  dispose(): void {
    this.releaseWatchers()
    this.nodes.clear()
    this.root = null
    this.buildings = null
    this.context = null
    this.podium = null
    this.site = null
  }

  private readonly onChildAdded = ({ child, target }: { child: Object3D; target: Object3D }) => {
    if (target === this.root) {
      if (child.name === 'Buildings' || !this.buildings) this.refreshBuildings()
      if (!this.nodes.has('Park') && namedChild(child, 'Park')) this.refreshSite()
      return
    }
    if (target === this.buildings) {
      if (child.name === 'AboveGradeContext' || !this.context) this.refreshContext()
      return
    }
    if (target === this.context) {
      if (child.name === 'Podium') this.refreshPodium()
      else if (child.name === 'Parcel') this.refreshParcel()
      return
    }
    if (target === this.podium && PODIUM_CHILD_NAMES.has(child.name as PodiumCourtNodeName)) {
      this.refreshPodiumChild(child.name as PodiumCourtNodeName)
      return
    }
    if (target === this.site && child.name === 'Park') this.refreshPark()
  }

  private readonly onChildRemoved = ({ child, target }: { child: Object3D; target: Object3D }) => {
    if (target === this.root) {
      if (child === this.buildings) this.refreshBuildings()
      if (child === this.site) this.refreshSite()
      return
    }
    if (target === this.buildings && child === this.context) {
      this.refreshContext()
      return
    }
    if (target === this.context) {
      if (child === this.podium) this.refreshPodium()
      if (child === this.nodes.get('Parcel')) this.refreshParcel()
      return
    }
    if (target === this.podium && child === this.nodes.get(child.name as PodiumCourtNodeName)) {
      this.refreshPodiumChild(child.name as PodiumCourtNodeName)
      return
    }
    if (target === this.site && child === this.nodes.get('Park')) this.refreshPark()
  }

  private refreshBuildings(): void {
    const next = namedChild(this.root, 'Buildings') ?? null
    if (next !== this.buildings) {
      this.setContext(null)
      this.unwatch(this.buildings)
      this.buildings = next
      this.watch(next)
    }
    this.refreshContext()
  }

  private refreshContext(): void {
    const next = namedChild(this.buildings, 'AboveGradeContext') ?? null
    if (next !== this.context) {
      this.setContext(next)
      return
    }
    this.refreshParcel()
    this.refreshPodium()
  }

  private setContext(next: Object3D | null): void {
    this.setPodium(null)
    this.nodes.delete('Parcel')
    this.unwatch(this.context)
    this.context = next
    this.watch(next)
    this.refreshParcel()
    this.refreshPodium()
  }

  private refreshParcel(): void {
    this.setNode('Parcel', namedChild(this.context, 'Parcel'))
  }

  private refreshPodium(): void {
    this.setPodium(namedChild(this.context, 'Podium') ?? null)
  }

  private setPodium(next: Object3D | null): void {
    if (next !== this.podium) {
      this.unwatch(this.podium)
      this.podium = next
      this.watch(next)
    }
    this.setNode('Podium', next ?? undefined)
    for (const name of PODIUM_CHILD_NAMES) this.refreshPodiumChild(name)
  }

  private refreshPodiumChild(name: PodiumCourtNodeName): void {
    this.setNode(name, namedChild(this.podium, name))
  }

  private refreshSite(): void {
    let nextSite: Object3D | null = null
    let nextPark: Object3D | undefined
    for (const child of this.root?.children ?? []) {
      const park = namedChild(child, 'Park')
      if (!park) continue
      nextSite = child
      nextPark = park
      break
    }
    if (nextSite !== this.site) {
      this.unwatch(this.site)
      this.site = nextSite
      this.watch(nextSite)
    }
    this.setNode('Park', nextPark)
  }

  private refreshPark(): void {
    this.setNode('Park', namedChild(this.site, 'Park'))
  }

  private refreshNode(name: PodiumCourtNodeName): void {
    if (name === 'Park') this.refreshSite()
    else if (name === 'Parcel') this.refreshParcel()
    else if (name === 'Podium') this.refreshPodium()
    else this.refreshPodiumChild(name)
  }

  private isCurrent(name: PodiumCourtNodeName, node: Object3D): boolean {
    if (name === 'Park') return node.parent === this.site && this.site?.parent === this.root
    if (name === 'Parcel') return node.parent === this.context
    if (name === 'Podium') return node === this.podium && node.parent === this.context
    return node.parent === this.podium
  }

  private setNode(name: PodiumCourtNodeName, node: Object3D | undefined): void {
    if (node) this.nodes.set(name, node)
    else this.nodes.delete(name)
  }

  private watch(node: Object3D | null): void {
    if (!node || this.watched.has(node)) return
    node.addEventListener('childadded', this.onChildAdded)
    node.addEventListener('childremoved', this.onChildRemoved)
    this.watched.add(node)
  }

  private unwatch(node: Object3D | null): void {
    if (!node || !this.watched.delete(node)) return
    node.removeEventListener('childadded', this.onChildAdded)
    node.removeEventListener('childremoved', this.onChildRemoved)
  }

  private releaseWatchers(): void {
    for (const node of this.watched) {
      node.removeEventListener('childadded', this.onChildAdded)
      node.removeEventListener('childremoved', this.onChildRemoved)
    }
    this.watched.clear()
  }
}
