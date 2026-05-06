import React, { useState, useMemo, useRef, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  useProjects,
  useCreateProject,
  useUpdateProject,
  useDeleteProject,
  useClients,
  PROJECT_STATUS_LABELS,
  type ProjectRow,
  type CreateProjectInput,
  type ProjectStatus,
} from "@/state";
import { ProjectFormDialog } from "@/components/projects/ProjectFormDialog";
import { DeleteProjectDialog } from "@/components/projects/DeleteProjectDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  Search,
  MoreHorizontal,
  Pencil,
  Trash2,
  Grid3X3,
  Lock,
  FolderKanban,
} from "lucide-react";

const STATUS_COLORS: Record<ProjectStatus, string> = {
  draft: "bg-slate-500/20 text-slate-400 border-slate-500/40",
  in_progress: "bg-blue-500/20 text-blue-400 border-blue-500/40",
  optimized: "bg-green-500/20 text-green-400 border-green-500/40",
  cutting: "bg-amber-500/20 text-amber-400 border-amber-500/40",
  completed: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40",
  archived: "bg-zinc-500/20 text-zinc-400 border-zinc-500/40",
};

export default function Projects() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const filterClientId = searchParams.get("clientId") || undefined;

  const { data: projects, isLoading } = useProjects({ clientId: filterClientId });
  const { data: clients } = useClients();
  const createProject = useCreateProject();
  const updateProject = useUpdateProject();
  const deleteProject = useDeleteProject();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectRow | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState<ProjectRow | null>(null);
  const newProjectButtonRef = useRef<HTMLButtonElement | null>(null);

  const restoreFocusAfterDeleteDialog = useCallback(() => {
    requestAnimationFrame(() => {
      newProjectButtonRef.current?.focus();
    });
  }, []);

  const filtered = useMemo(() => {
    if (!projects) return [];
    let list = projects;
    if (statusFilter !== "all") {
      list = list.filter((p) => p.status === statusFilter);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.client_name?.toLowerCase().includes(q) ||
          p.room_location?.toLowerCase().includes(q) ||
          p.description?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [projects, search, statusFilter]);

  const filterClientName = useMemo(() => {
    if (!filterClientId || !clients) return null;
    return clients.find((c) => c.id === filterClientId)?.name ?? null;
  }, [filterClientId, clients]);

  const handleCreate = () => {
    setEditingProject(null);
    setFormOpen(true);
  };

  const handleEdit = (project: ProjectRow) => {
    setEditingProject(project);
    // Defer opening the dialog so Radix dropdown can fully close first (avoids overlay/focus trap conflict).
    setTimeout(() => setFormOpen(true), 0);
  };

  const handleFormSubmit = async (values: CreateProjectInput & { status?: ProjectStatus; kerf_width_mm?: number }) => {
    if (editingProject) {
      await updateProject.mutateAsync({ id: editingProject.id, ...values });
    } else {
      await createProject.mutateAsync(values);
    }
    setFormOpen(false);
    setEditingProject(null);
  };

  const handleDeleteClick = (project: ProjectRow) => {
    setDeletingProject(project);
    // Defer opening the dialog so Radix dropdown can fully close first.
    setTimeout(() => setDeleteDialogOpen(true), 0);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingProject) return;
    const projectId = deletingProject.id;
    // Close the modal immediately so the UI never remains blocked by the overlay.
    setDeleteDialogOpen(false);
    setDeletingProject(null);
    await deleteProject.mutateAsync(projectId);
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-[400px]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">
            Projects
            {filterClientName && (
              <span className="text-muted-foreground font-normal text-lg ml-2">
                for {filterClientName}
              </span>
            )}
          </h1>
          <p className="text-muted-foreground">
            Each project belongs to a client and contains parts, slabs, and layouts.
          </p>
        </div>
        <Button ref={newProjectButtonRef} onClick={handleCreate} className="gap-2">
          <Plus className="w-4 h-4" />
          New Project
        </Button>
      </div>

      <div className="flex items-center gap-4 flex-wrap">
        <div className="relative max-w-sm flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search projects..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="Filter by status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            {Object.entries(PROJECT_STATUS_LABELS).map(([val, label]) => (
              <SelectItem key={val} value={val}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filterClientId && (
          <Button variant="ghost" size="sm" onClick={() => navigate("/projects")}>
            Clear client filter
          </Button>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <FolderKanban className="w-4 h-4" />
            {filtered.length} Project{filtered.length !== 1 ? "s" : ""}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <FolderKanban className="w-12 h-12 mb-2 opacity-50" />
              <p className="font-medium">{projects?.length ? "No matching projects" : "No projects yet"}</p>
              <p className="text-sm">
                {projects?.length ? "Try a different search or filter." : "Create a project to start adding parts and optimizing layouts."}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Room</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Kerf</TableHead>
                  <TableHead className="w-[100px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((project) => (
                  <TableRow key={project.id} className="group">
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        {project.name}
                        {project.locked && (
                          <Lock className="w-3.5 h-3.5 text-amber-500" />
                        )}
                      </div>
                    </TableCell>
                    <TableCell>{project.client_name || "—"}</TableCell>
                    <TableCell>{project.room_location || "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={STATUS_COLORS[project.status]}>
                        {PROJECT_STATUS_LABELS[project.status]}
                      </Badge>
                    </TableCell>
                    <TableCell>{project.kerf_width_mm}mm</TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => {
                              // Defer navigation so dropdown can close and clean up first.
                              setTimeout(() => navigate(`/optimizer?projectId=${project.id}`), 0);
                            }}
                          >
                            <Grid3X3 className="mr-2 h-4 w-4" />
                            Open in Optimizer
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleEdit(project)}>
                            <Pencil className="mr-2 h-4 w-4" />
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => handleDeleteClick(project)}
                            className="text-destructive focus:text-destructive"
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ProjectFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        project={editingProject}
        defaultClientId={filterClientId}
        onSubmit={handleFormSubmit}
        isSubmitting={createProject.isPending || updateProject.isPending}
      />

      <DeleteProjectDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        project={deletingProject}
        onConfirm={handleDeleteConfirm}
        isDeleting={deleteProject.isPending}
        onRestoreFocus={restoreFocusAfterDeleteDialog}
      />
    </div>
  );
}
