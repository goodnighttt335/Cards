import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useWindowVirtualizer } from '@tanstack/react-virtual'

interface VirtualCardListProps<T> {
  items: T[]
  itemKey: (item: T) => string
  children: (item: T) => ReactNode
}

/** 窗口滚动虚拟列表：只渲染可视行及少量缓冲行，并自动测量每行真实高度。 */
export function VirtualCardList<T>({ items, itemKey, children }: VirtualCardListProps<T>) {
  const listRef = useRef<HTMLDivElement>(null)
  const [scrollMargin, setScrollMargin] = useState(0)
  const rowVirtualizer = useWindowVirtualizer({
    count: items.length,
    estimateSize: () => 92,
    overscan: 8,
    scrollMargin,
  })

  // 页面标题、提示或窗口尺寸变化后，重新校准列表距离文档顶部的偏移。
  useLayoutEffect(() => {
    const updateOffset = () => setScrollMargin(listRef.current?.offsetTop ?? 0)
    updateOffset()
    window.addEventListener('resize', updateOffset)
    return () => window.removeEventListener('resize', updateOffset)
  }, [items.length])

  return (
    <div ref={listRef} className="item-list virtual-card-list" role="list">
      <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const item = items[virtualRow.index]
          return (
            <div
              key={itemKey(item)}
              data-index={virtualRow.index}
              ref={rowVirtualizer.measureElement}
              className="virtual-card-row"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start - rowVirtualizer.options.scrollMargin}px)`,
                paddingBottom: 8,
              }}
            >
              {children(item)}
            </div>
          )
        })}
      </div>
    </div>
  )
}
