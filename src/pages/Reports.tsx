import React, { useMemo, useState } from "react";
import { format, parseISO, startOfDay, subDays } from "date-fns";
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  useClients,
  useOptimizationHistory,
  useProjects,
  PROJECT_STATUS_LABELS,
  type MaterialSummaryItem,
  type OptimizationHistoryRun,
} from "@/state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertCircle, BarChart3, FileSearch, FolderKanban, Layers3, Users } from "lucide-react";

type TimeframeOption = "30d" | "90d" | "365d" | "all";

type MaterialAggregate = MaterialSummaryItem & {
  runsCount: number;
  yieldPercentage: number;
};

type ProjectAggregate = {
  projectId: string | null;
  projectName: string;
  clientName: string;
  status: string | null;
  runsCount: number;
  partsCount: number;
  unplacedPartsCount: number;
  totalSlabAreaMm2: number;
  placedAreaMm2: number;
  wasteAreaMm2: number;
  avgWastePercentage: number;
};

type ClientAggregate = {
  clientId: string | null;
  clientName: string;
  runsCount: number;
  projectsCount: number;
  partsCount: number;
  totalSlabAreaMm2: number;
  placedAreaMm2: number;
  wasteAreaMm2: number;
  avgWastePercentage: number;
};

const yieldChartConfig = {
  yield: {
    label: "Yield %",
    color: "hsl(var(--primary))",
  },
  waste: {
    label: "Waste %",
    color: "hsl(12 76% 61%)",
  },
} satisfies ChartConfig;

const materialChartConfig = {
  waste: {
    label: "Waste m²",
    color: "hsl(24 95% 53%)",
  },
} satisfies ChartConfig;

function formatAreaMm2AsSquareMeters(value: number): string {
  return `${(value / 1_000_000).toFixed(2)} m²`;
}

function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`;
}

function runYieldPercentage(run: Pick<OptimizationHistoryRun, "placed_area_mm2" | "total_slab_area_mm2">): number {
  const total = Number(run.total_slab_area_mm2 ?? 0);
  const placed = Number(run.placed_area_mm2 ?? 0);
  if (total <= 0) return 0;
  return (placed / total) * 100;
}

export default function Reports() {
  const [timeframe, setTimeframe] = useState<TimeframeOption>("90d");
  const [clientFilter, setClientFilter] = useState<string>("all");
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [materialFilter, setMaterialFilter] = useState<string>("all");

  const createdFrom = useMemo(() => {
    if (timeframe === "all") return null;
    const days = timeframe === "30d" ? 30 : timeframe === "90d" ? 90 : 365;
    return startOfDay(subDays(new Date(), days)).toISOString();
  }, [timeframe]);

  const { data: runs = [], isLoading, error } = useOptimizationHistory({
    createdFrom,
    clientId: clientFilter === "all" ? null : clientFilter,
    projectId: projectFilter === "all" ? null : projectFilter,
  });
  const { data: clients = [] } = useClients();
  const { data: projects = [] } = useProjects({
    clientId: clientFilter === "all" ? undefined : clientFilter,
  });

  const materialOptions = useMemo(() => {
    const map = new Map<string, { label: string; signature: string }>();
    runs.forEach((run) => {
      run.materialSummaryItems.forEach((item) => {
        if (!item.signature || map.has(item.signature)) return;
        map.set(item.signature, {
          signature: item.signature,
          label: `${item.materialName} · ${item.stoneType} · ${item.thicknessMm ?? "?"}mm`,
        });
      });
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [runs]);

  const filteredRuns = useMemo(() => {
    return runs.filter((run) => {
      if (statusFilter !== "all" && run.projectStatus !== statusFilter) return false;
      if (materialFilter !== "all") {
        const hasMaterial = run.materialSummaryItems.some((item) => item.signature === materialFilter);
        if (!hasMaterial) return false;
      }
      return true;
    });
  }, [materialFilter, runs, statusFilter]);

  const kpis = useMemo(() => {
    const totalRuns = filteredRuns.length;
    const totalSlabAreaMm2 = filteredRuns.reduce((sum, run) => sum + Number(run.total_slab_area_mm2 ?? 0), 0);
    const totalPlacedAreaMm2 = filteredRuns.reduce((sum, run) => sum + Number(run.placed_area_mm2 ?? 0), 0);
    const totalWasteAreaMm2 = filteredRuns.reduce((sum, run) => sum + Number(run.waste_area_mm2 ?? 0), 0);
    const totalUnplacedParts = filteredRuns.reduce((sum, run) => sum + Number(run.unplaced_parts_count ?? 0), 0);
    const uniqueProjects = new Set(filteredRuns.map((run) => run.project_id).filter(Boolean));
    const yieldPercentage = totalSlabAreaMm2 > 0 ? (totalPlacedAreaMm2 / totalSlabAreaMm2) * 100 : 0;

    return {
      totalRuns,
      totalSlabAreaMm2,
      totalPlacedAreaMm2,
      totalWasteAreaMm2,
      totalUnplacedParts,
      uniqueProjects: uniqueProjects.size,
      yieldPercentage,
    };
  }, [filteredRuns]);

  const monthlyTrend = useMemo(() => {
    const buckets = new Map<string, { label: string; totalArea: number; placedArea: number; wasteArea: number }>();
    filteredRuns.forEach((run) => {
      const createdAt = run.created_at ? parseISO(run.created_at) : new Date();
      const key = format(createdAt, "yyyy-MM");
      const existing = buckets.get(key) ?? {
        label: format(createdAt, "MMM yyyy"),
        totalArea: 0,
        placedArea: 0,
        wasteArea: 0,
      };
      existing.totalArea += Number(run.total_slab_area_mm2 ?? 0);
      existing.placedArea += Number(run.placed_area_mm2 ?? 0);
      existing.wasteArea += Number(run.waste_area_mm2 ?? 0);
      buckets.set(key, existing);
    });

    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-8)
      .map(([, bucket]) => ({
        month: bucket.label,
        yield: bucket.totalArea > 0 ? Number((((bucket.placedArea / bucket.totalArea) * 100)).toFixed(1)) : 0,
        waste: bucket.totalArea > 0 ? Number((((bucket.wasteArea / bucket.totalArea) * 100)).toFixed(1)) : 0,
      }));
  }, [filteredRuns]);

  const materialPerformance = useMemo<MaterialAggregate[]>(() => {
    const map = new Map<string, MaterialAggregate>();
    filteredRuns.forEach((run) => {
      run.materialSummaryItems.forEach((item) => {
        const existing = map.get(item.signature) ?? {
          ...item,
          runsCount: 0,
          yieldPercentage: 0,
        };
        existing.partsCount += item.partsCount;
        existing.placedPartsCount += item.placedPartsCount;
        existing.unplacedPartsCount += item.unplacedPartsCount;
        existing.partAreaMm2 += item.partAreaMm2;
        existing.placedAreaMm2 += item.placedAreaMm2;
        existing.unplacedAreaMm2 += item.unplacedAreaMm2;
        existing.slabCount += item.slabCount;
        existing.totalSlabAreaMm2 += item.totalSlabAreaMm2;
        existing.wasteAreaMm2 += item.wasteAreaMm2;
        existing.runsCount += 1;
        map.set(item.signature, existing);
      });
    });

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        yieldPercentage: item.totalSlabAreaMm2 > 0 ? (item.placedAreaMm2 / item.totalSlabAreaMm2) * 100 : 0,
      }))
      .sort((a, b) => b.wasteAreaMm2 - a.wasteAreaMm2);
  }, [filteredRuns]);

  const materialWasteChartData = useMemo(() => {
    return materialPerformance.slice(0, 6).map((item) => ({
      material: item.materialName.length > 18 ? `${item.materialName.slice(0, 18)}…` : item.materialName,
      waste: Number((item.wasteAreaMm2 / 1_000_000).toFixed(2)),
    }));
  }, [materialPerformance]);

  const projectPerformance = useMemo<ProjectAggregate[]>(() => {
    const map = new Map<string, ProjectAggregate>();
    filteredRuns.forEach((run) => {
      const key = run.project_id ?? `unlinked:${run.id}`;
      const existing = map.get(key) ?? {
        projectId: run.project_id,
        projectName: run.projectName ?? "Unknown project",
        clientName: run.clientName ?? "Unknown client",
        status: run.projectStatus,
        runsCount: 0,
        partsCount: 0,
        unplacedPartsCount: 0,
        totalSlabAreaMm2: 0,
        placedAreaMm2: 0,
        wasteAreaMm2: 0,
        avgWastePercentage: 0,
      };
      existing.runsCount += 1;
      existing.partsCount += Number(run.parts_count ?? 0);
      existing.unplacedPartsCount += Number(run.unplaced_parts_count ?? 0);
      existing.totalSlabAreaMm2 += Number(run.total_slab_area_mm2 ?? 0);
      existing.placedAreaMm2 += Number(run.placed_area_mm2 ?? 0);
      existing.wasteAreaMm2 += Number(run.waste_area_mm2 ?? 0);
      existing.avgWastePercentage += Number(run.waste_percentage ?? 0);
      map.set(key, existing);
    });
    return Array.from(map.values())
      .map((item) => ({
        ...item,
        avgWastePercentage: item.runsCount > 0 ? item.avgWastePercentage / item.runsCount : 0,
      }))
      .sort((a, b) => b.wasteAreaMm2 - a.wasteAreaMm2);
  }, [filteredRuns]);

  const clientPerformance = useMemo<ClientAggregate[]>(() => {
    const map = new Map<string, ClientAggregate & { projectIds: Set<string> }>();
    filteredRuns.forEach((run) => {
      const key = run.client_id ?? `unlinked:${run.id}`;
      const existing = map.get(key) ?? {
        clientId: run.client_id,
        clientName: run.clientName ?? "Unknown client",
        runsCount: 0,
        projectsCount: 0,
        partsCount: 0,
        totalSlabAreaMm2: 0,
        placedAreaMm2: 0,
        wasteAreaMm2: 0,
        avgWastePercentage: 0,
        projectIds: new Set<string>(),
      };
      existing.runsCount += 1;
      existing.partsCount += Number(run.parts_count ?? 0);
      existing.totalSlabAreaMm2 += Number(run.total_slab_area_mm2 ?? 0);
      existing.placedAreaMm2 += Number(run.placed_area_mm2 ?? 0);
      existing.wasteAreaMm2 += Number(run.waste_area_mm2 ?? 0);
      existing.avgWastePercentage += Number(run.waste_percentage ?? 0);
      if (run.project_id) existing.projectIds.add(run.project_id);
      map.set(key, existing);
    });
    return Array.from(map.values())
      .map(({ projectIds, ...item }) => ({
        ...item,
        projectsCount: projectIds.size,
        avgWastePercentage: item.runsCount > 0 ? item.avgWastePercentage / item.runsCount : 0,
      }))
      .sort((a, b) => b.wasteAreaMm2 - a.wasteAreaMm2);
  }, [filteredRuns]);

  const recentRuns = useMemo(() => filteredRuns.slice(0, 12), [filteredRuns]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-[320px]" />
        <Skeleton className="h-[320px]" />
      </div>
    );
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>Failed to load reports</AlertTitle>
        <AlertDescription>{(error as Error).message}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Reports</h1>
          <p className="text-muted-foreground">
            Query saved nesting runs by project, client, status, material, and time window.
          </p>
        </div>
        <Badge variant="outline" className="w-fit">
          {filteredRuns.length} saved optimization run{filteredRuns.length === 1 ? "" : "s"}
        </Badge>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <FileSearch className="h-4 w-4" />
            Filters
          </CardTitle>
          <CardDescription>Reports are driven from persisted optimization history tied to projects and clients.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <Select value={timeframe} onValueChange={(value) => setTimeframe(value as TimeframeOption)}>
            <SelectTrigger>
              <SelectValue placeholder="Timeframe" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="30d">Last 30 days</SelectItem>
              <SelectItem value="90d">Last 90 days</SelectItem>
              <SelectItem value="365d">Last 12 months</SelectItem>
              <SelectItem value="all">All time</SelectItem>
            </SelectContent>
          </Select>

          <Select value={clientFilter} onValueChange={setClientFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Client" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All clients</SelectItem>
              {clients.map((client) => (
                <SelectItem key={client.id} value={client.id}>
                  {client.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={projectFilter} onValueChange={setProjectFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Project" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All projects</SelectItem>
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {Object.entries(PROJECT_STATUS_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={materialFilter} onValueChange={setMaterialFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Material" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All materials</SelectItem>
              {materialOptions.map((material) => (
                <SelectItem key={material.signature} value={material.signature}>
                  {material.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {filteredRuns.length === 0 ? (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>No optimization history yet</AlertTitle>
          <AlertDescription>
            Run the nesting optimizer on a project to start building reportable history.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <BarChart3 className="h-4 w-4" />
                  Overall Yield
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{formatPercent(kpis.yieldPercentage)}</div>
                <p className="text-xs text-muted-foreground mt-1">
                  {formatAreaMm2AsSquareMeters(kpis.totalPlacedAreaMm2)} placed from {formatAreaMm2AsSquareMeters(kpis.totalSlabAreaMm2)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Layers3 className="h-4 w-4" />
                  Waste Area
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{formatAreaMm2AsSquareMeters(kpis.totalWasteAreaMm2)}</div>
                <p className="text-xs text-muted-foreground mt-1">Across {kpis.totalRuns} saved optimization run(s)</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FolderKanban className="h-4 w-4" />
                  Projects Covered
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{kpis.uniqueProjects}</div>
                <p className="text-xs text-muted-foreground mt-1">Linked to persisted project history</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <AlertCircle className="h-4 w-4" />
                  Unplaced Parts
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{kpis.totalUnplacedParts}</div>
                <p className="text-xs text-muted-foreground mt-1">Useful for identifying capacity and material gaps</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Yield Trend</CardTitle>
                <CardDescription>Weighted monthly yield based on saved slab area and placed area.</CardDescription>
              </CardHeader>
              <CardContent>
                <ChartContainer config={yieldChartConfig} className="h-[280px] w-full">
                  <LineChart data={monthlyTrend}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="month" tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis tickFormatter={(value) => `${value}%`} axisLine={false} tickLine={false} width={42} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Line type="monotone" dataKey="yield" stroke="var(--color-yield)" strokeWidth={2.5} dot={false} />
                    <Line type="monotone" dataKey="waste" stroke="var(--color-waste)" strokeWidth={2} dot={false} />
                  </LineChart>
                </ChartContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Top Waste by Material</CardTitle>
                <CardDescription>Highlights materials generating the most waste area.</CardDescription>
              </CardHeader>
              <CardContent>
                <ChartContainer config={materialChartConfig} className="h-[280px] w-full">
                  <BarChart data={materialWasteChartData} layout="vertical" margin={{ left: 8, right: 16 }}>
                    <CartesianGrid horizontal={false} />
                    <XAxis type="number" tickLine={false} axisLine={false} />
                    <YAxis dataKey="material" type="category" tickLine={false} axisLine={false} width={110} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar dataKey="waste" fill="var(--color-waste)" radius={4} />
                  </BarChart>
                </ChartContainer>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Material Performance</CardTitle>
                <CardDescription>Waste, yield, and part placement by material signature.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Material</TableHead>
                      <TableHead>Yield</TableHead>
                      <TableHead>Waste</TableHead>
                      <TableHead>Parts</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {materialPerformance.slice(0, 10).map((item) => (
                      <TableRow key={item.signature}>
                        <TableCell>
                          <div className="font-medium">{item.materialName}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.stoneType} · {item.thicknessMm ?? "?"}mm
                          </div>
                        </TableCell>
                        <TableCell className="w-[180px]">
                          <div className="space-y-2">
                            <div className="text-sm">{formatPercent(item.yieldPercentage)}</div>
                            <Progress value={item.yieldPercentage} />
                          </div>
                        </TableCell>
                        <TableCell>{formatAreaMm2AsSquareMeters(item.wasteAreaMm2)}</TableCell>
                        <TableCell>
                          {item.placedPartsCount}/{item.partsCount}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Project Performance</CardTitle>
                <CardDescription>Which projects are consuming the most area and generating the most waste.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Project</TableHead>
                      <TableHead>Client</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Waste</TableHead>
                      <TableHead>Runs</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {projectPerformance.slice(0, 10).map((item) => (
                      <TableRow key={item.projectId ?? item.projectName}>
                        <TableCell className="font-medium">{item.projectName}</TableCell>
                        <TableCell>{item.clientName}</TableCell>
                        <TableCell>
                          {item.status ? (
                            <Badge variant="outline">{PROJECT_STATUS_LABELS[item.status as keyof typeof PROJECT_STATUS_LABELS] ?? item.status}</Badge>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell>{formatAreaMm2AsSquareMeters(item.wasteAreaMm2)}</TableCell>
                        <TableCell>{item.runsCount}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-[1.1fr,1.4fr]">
            <Card>
              <CardHeader>
                <CardTitle>Client Summary</CardTitle>
                <CardDescription>Roll-up of saved optimization activity by client.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Client</TableHead>
                      <TableHead>Projects</TableHead>
                      <TableHead>Waste</TableHead>
                      <TableHead>Runs</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {clientPerformance.slice(0, 8).map((item) => (
                      <TableRow key={item.clientId ?? item.clientName}>
                        <TableCell className="font-medium">{item.clientName}</TableCell>
                        <TableCell>{item.projectsCount}</TableCell>
                        <TableCell>{formatAreaMm2AsSquareMeters(item.wasteAreaMm2)}</TableCell>
                        <TableCell>{item.runsCount}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Recent Optimization Runs</CardTitle>
                <CardDescription>Every saved run keeps its relationship to project and client for later interrogation.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>When</TableHead>
                      <TableHead>Project</TableHead>
                      <TableHead>Client</TableHead>
                      <TableHead>Algorithm</TableHead>
                      <TableHead>Yield</TableHead>
                      <TableHead>Unplaced</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recentRuns.map((run) => (
                      <TableRow key={run.id}>
                        <TableCell>{run.created_at ? format(parseISO(run.created_at), "dd MMM yyyy HH:mm") : "—"}</TableCell>
                        <TableCell className="font-medium">{run.projectName ?? "Unknown project"}</TableCell>
                        <TableCell>{run.clientName ?? "Unknown client"}</TableCell>
                        <TableCell>{run.algorithm ?? "—"}</TableCell>
                        <TableCell>{formatPercent(runYieldPercentage(run))}</TableCell>
                        <TableCell>{run.unplaced_parts_count}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
