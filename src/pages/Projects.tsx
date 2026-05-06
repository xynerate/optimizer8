import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Search, Pencil, Trash2, Play, FolderKanban } from "lucide-react";
import { useClients } from "@/hooks/useClients";
import { useProjects } from "@/hooks/useProjects";
import type { Tables } from "@/types/supabase";
import { PROJECT_STATUSES } from "@/state";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type ProjectStatus = Tables<"projects">["status"];
type ProjectWithClient = ReturnType<typeof useProjects>["projects"][number];

interface ProjectFormValues {
  name: string;
  client_id: string;
  status: ProjectStatus;
  kerf_width_mm: string;
  room_location: string;
  description: string;
}

const emptyProjectForm: ProjectFormValues = {
  name: "",
  client_id: "",
  status: "draft",
  kerf_width_mm: "3",
  room_location: "",
  description: "",
};

export default function Projects() {
  const navigate = useNavigate();
  const { clients, isLoading: clientsLoading } = useClients();
  const { projects, isLoading, error, createProject, updateProject, deleteProject } = useProjects();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | "all">("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectWithClient | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState<ProjectWithClient | null>(null);
  const [formValues, setFormValues] = useState<ProjectFormValues>(emptyProjectForm);

  const filteredProjects = useMemo(() => {
    return projects.filter((project) => {
      if (statusFilter !== "all" && project.status !== statusFilter) return false;

      if (!searchQuery.trim()) return true;
      const query = searchQuery.toLowerCase();
      return (
        project.name.toLowerCase().includes(query) ||
        (project.clients?.name || "").toLowerCase().includes(query) ||
        (project.room_location || "").toLowerCase().includes(query)
      );
    });
  }, [projects, searchQuery, statusFilter]);

  const stats = useMemo(() => {
    return {
      total: projects.length,
      draft: projects.filter((project) => project.status === "draft").length,
      inProgress: projects.filter((project) => project.status === "in_progress").length,
      completed: projects.filter((project) => project.status === "completed").length,
    };
  }, [projects]);

  const openCreateDialog = () => {
    setEditingProject(null);
    setFormValues({
      ...emptyProjectForm,
      client_id: clients[0]?.id || "",
    });
    setFormOpen(true);
  };

  const openEditDialog = (project: ProjectWithClient) => {
    setEditingProject(project);
    setFormValues({
      name: project.name,
      client_id: project.client_id,
      status: project.status,
      kerf_width_mm: String(project.kerf_width_mm ?? 3),
      room_location: project.room_location || "",
      description: project.description || "",
    });
    setFormOpen(true);
  };

  const handleSaveProject = async () => {
    const name = formValues.name.trim();
    const clientId = formValues.client_id;
    const kerf = Number(formValues.kerf_width_mm);
    if (!name || !clientId || !Number.isFinite(kerf) || kerf <= 0) return;

    const payload = {
      name,
      client_id: clientId,
      status: formValues.status,
      kerf_width_mm: kerf,
      room_location: formValues.room_location.trim() || null,
      description: formValues.description.trim() || null,
    };

    if (editingProject) {
      await updateProject.mutateAsync({ id: editingProject.id, ...payload });
    } else {
      await createProject.mutateAsync(payload);
    }

    setFormOpen(false);
    setEditingProject(null);
    setFormValues(emptyProjectForm);
  };

  const handleDeleteProject = async () => {
    if (!deletingProject) return;
    await deleteProject.mutateAsync(deletingProject.id);
    setDeleteDialogOpen(false);
    setDeletingProject(null);
  };

  const openOptimizer = (projectId: string) => {
    navigate(`/optimizer?projectId=${encodeURIComponent(projectId)}`);
  };

  const statusBadgeVariant = (status: ProjectStatus): "default" | "secondary" | "outline" => {
    switch (status) {
      case "in_progress":
        return "default";
      case "completed":
        return "secondary";
      default:
        return "outline";
    }
  };

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Error</AlertTitle>
        <AlertDescription>Failed to load projects. Please try again.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Projects</h1>
          <p className="text-muted-foreground">Track jobs, linked clients, and optimization flow.</p>
        </div>
        <Button onClick={openCreateDialog} className="gap-2" disabled={clientsLoading || clients.length === 0}>
          <Plus className="h-4 w-4" />
          New Project
        </Button>
      </div>

      {clients.length === 0 && !clientsLoading && (
        <Alert>
          <AlertTitle>No clients available</AlertTitle>
          <AlertDescription>
            Add at least one client before creating a project.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Total</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.total}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Draft</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.draft}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">In Progress</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.inProgress}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Completed</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.completed}</p>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search by project, client, room..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as ProjectStatus | "all")}>
          <SelectTrigger className="w-[190px]">
            <SelectValue placeholder="Filter by status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {PROJECT_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {status.replace("_", " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="border border-dashed rounded-lg min-h-[240px] flex flex-col items-center justify-center text-center px-6">
          <FolderKanban className="h-10 w-10 text-muted-foreground/60 mb-3" />
          <h2 className="text-lg font-semibold">No projects found</h2>
          <p className="text-muted-foreground mb-4">
            {projects.length === 0
              ? "Create your first project to start optimization."
              : "No projects match your current filters."}
          </p>
          {projects.length === 0 && clients.length > 0 && (
            <Button onClick={openCreateDialog}>
              <Plus className="h-4 w-4 mr-2" />
              Create First Project
            </Button>
          )}
        </div>
      ) : (
        <div className="border rounded-lg">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Kerf (mm)</TableHead>
                <TableHead>Room</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredProjects.map((project) => (
                <TableRow key={project.id}>
                  <TableCell className="font-medium">{project.name}</TableCell>
                  <TableCell>{project.clients?.name || "-"}</TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(project.status)}>
                      {project.status.replace("_", " ")}
                    </Badge>
                  </TableCell>
                  <TableCell>{project.kerf_width_mm}</TableCell>
                  <TableCell>{project.room_location || "-"}</TableCell>
                  <TableCell>{new Date(project.updated_at).toLocaleDateString()}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => openOptimizer(project.id)}
                        aria-label={`Open optimizer for ${project.name}`}
                      >
                        <Play className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => openEditDialog(project)}
                        aria-label={`Edit ${project.name}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-destructive hover:text-destructive"
                        onClick={() => {
                          setDeletingProject(project);
                          setDeleteDialogOpen(true);
                        }}
                        aria-label={`Delete ${project.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{editingProject ? "Edit Project" : "Create Project"}</DialogTitle>
            <DialogDescription>
              Set project details and default settings for optimization.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="project-name">Project Name *</Label>
                <Input
                  id="project-name"
                  value={formValues.name}
                  onChange={(event) =>
                    setFormValues((prev) => ({ ...prev, name: event.target.value }))
                  }
                  placeholder="Kitchen Island - Smith"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="project-client">Client *</Label>
                <Select
                  value={formValues.client_id}
                  onValueChange={(value) =>
                    setFormValues((prev) => ({ ...prev, client_id: value }))
                  }
                >
                  <SelectTrigger id="project-client">
                    <SelectValue placeholder="Select client" />
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map((client) => (
                      <SelectItem key={client.id} value={client.id}>
                        {client.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="project-status">Status</Label>
                <Select
                  value={formValues.status}
                  onValueChange={(value) =>
                    setFormValues((prev) => ({ ...prev, status: value as ProjectStatus }))
                  }
                >
                  <SelectTrigger id="project-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROJECT_STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>
                        {status.replace("_", " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="project-kerf">Kerf Width (mm) *</Label>
                <Input
                  id="project-kerf"
                  type="number"
                  min={0.1}
                  step={0.1}
                  value={formValues.kerf_width_mm}
                  onChange={(event) =>
                    setFormValues((prev) => ({ ...prev, kerf_width_mm: event.target.value }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="project-room">Room/Area</Label>
                <Input
                  id="project-room"
                  value={formValues.room_location}
                  onChange={(event) =>
                    setFormValues((prev) => ({ ...prev, room_location: event.target.value }))
                  }
                  placeholder="Kitchen, Bar..."
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="project-description">Description</Label>
              <Textarea
                id="project-description"
                value={formValues.description}
                onChange={(event) =>
                  setFormValues((prev) => ({ ...prev, description: event.target.value }))
                }
                rows={4}
                placeholder="Project notes, scope, and constraints..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => void handleSaveProject()}
              disabled={
                !formValues.name.trim() ||
                !formValues.client_id ||
                !Number.isFinite(Number(formValues.kerf_width_mm)) ||
                Number(formValues.kerf_width_mm) <= 0 ||
                createProject.isPending ||
                updateProject.isPending
              }
            >
              {createProject.isPending || updateProject.isPending ? "Saving..." : "Save Project"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Project</AlertDialogTitle>
            <AlertDialogDescription>
              Delete &quot;{deletingProject?.name}&quot;? This will remove linked parts and layout
              reservations if your DB constraints permit it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDeleteProject()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteProject.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
