import React from 'react';
import { NestingSlab, PlacedPart, getPartColorByDimensions, getLShapePath, L_SHAPE_BOUNDARY_DRAWN } from '@/lib/nesting-types';
import { cn } from '@/lib/utils';
import type { DiagramLabelStyle } from './SlabCanvas';

interface DiagramThumbnailProps {
  slab: NestingSlab;
  placements: PlacedPart[];
  className?: string;
  labelStyle?: DiagramLabelStyle;
  selectedPartId?: string | null;
}

const VIEWBOX_WIDTH = 180;
const VIEWBOX_HEIGHT = 110;
const PADDING = 8;

export function DiagramThumbnail({
  slab,
  placements,
  className,
  labelStyle = 'bold',
  selectedPartId = null,
}: DiagramThumbnailProps) {
  const availableWidth = VIEWBOX_WIDTH - PADDING * 2;
  const availableHeight = VIEWBOX_HEIGHT - PADDING * 2;
  const safeSlabWidth = Math.max(1, slab.width);
  const safeSlabHeight = Math.max(1, slab.height);
  const scale = Math.min(availableWidth / safeSlabWidth, availableHeight / safeSlabHeight);
  const drawWidth = safeSlabWidth * scale;
  const drawHeight = safeSlabHeight * scale;
  const originX = (VIEWBOX_WIDTH - drawWidth) / 2;
  const originY = (VIEWBOX_HEIGHT - drawHeight) / 2;
  const showBoldLabels = labelStyle === 'bold';

  return (
    <svg
      viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
      className={cn('block w-full', className)}
      role="img"
      aria-label={`${slab.name || 'Slab'} layout thumbnail`}
    >
      <defs>
        <linearGradient id={`thumb-slab-${slab.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop
            offset="0%"
            stopColor={slab.primaryColor || 'hsl(var(--muted))'}
          />
          <stop
            offset="100%"
            stopColor={slab.secondaryColor || slab.primaryColor || 'hsl(var(--muted))'}
          />
        </linearGradient>
      </defs>

      {L_SHAPE_BOUNDARY_DRAWN && slab.shapeData ? (
        <g transform={`translate(${originX}, ${originY}) scale(${scale})`}>
          <path
            d={getLShapePath(slab.shapeData)}
            fill={`url(#thumb-slab-${slab.id})`}
            stroke="hsl(var(--border))"
            strokeWidth={1.5 / scale}
            strokeLinejoin="miter"
          />
        </g>
      ) : (
        <rect
          x={originX}
          y={originY}
          width={drawWidth}
          height={drawHeight}
          rx={4}
          fill={`url(#thumb-slab-${slab.id})`}
          stroke="hsl(var(--border))"
          strokeWidth={1.5}
        />
      )}

      {placements.map((placement, index) => {
        const x = originX + placement.x * scale;
        const y = originY + placement.y * scale;
        const width = placement.width * scale;
        const height = placement.height * scale;
        const canLabel = width >= 24 && height >= 16;
        const isSelected = selectedPartId != null && placement.partId === selectedPartId;

        return (
          <g key={placement.partId}>
            <rect
              x={x}
              y={y}
              width={width}
              height={height}
              rx={2}
              fill={getPartColorByDimensions(placement.width, placement.height)}
              fillOpacity={isSelected ? 0.95 : 0.85}
              stroke={isSelected ? 'hsl(var(--primary))' : 'hsl(var(--background))'}
              strokeOpacity={isSelected ? 1 : 0.8}
              strokeWidth={isSelected ? 1.2 : 0.8}
            />
            {canLabel && (
              <text
                x={x + width / 2}
                y={y + height / 2}
                dominantBaseline="central"
                textAnchor="middle"
                fill={showBoldLabels ? 'white' : 'rgba(255,255,255,0.9)'}
                fontSize={showBoldLabels ? 11 : 9}
                fontWeight={showBoldLabels ? 700 : 500}
              >
                {index + 1}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
