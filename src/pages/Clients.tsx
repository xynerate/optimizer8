import { useMemo, useState } from "react";
import { Plus, Search, Pencil, Trash2, Users } from "lucide-react";
import { useClients } from "@/hooks/useClients";
import { useProjects } from "@/hooks/useProjects";
import type { Tables } from "@/types/supabase";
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

type Client = Tables<"clients">;

interface ClientFormValues {
  name: string;
  contact_name: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
}

const emptyClientForm: ClientFormValues = {
  name: "",
  contact_name: "",
  email: "",
  phone: "",
  address: "",
  notes: "",
};

export default function Clients() {
  const { clients, isLoading, error, createClient, updateClient, deleteClient } = useClients();
  const { projects } = useProjects();

  const [searchQuery, setSearchQuery] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingClient, setDeletingClient] = useState<Client | null>(null);
  const [formValues, setFormValues] = useState<ClientFormValues>(emptyClientForm);

  const projectCountByClient = useMemo(() => {
    return projects.reduce<Record<string, number>>((acc, project) => {
      const clientId = project.client_id;
      acc[clientId] = (acc[clientId] || 0) + 1;
      return acc;
    }, {});
  }, [projects]);

  const filteredClients = useMemo(() => {
    if (!searchQuery.trim()) return clients;
    const query = searchQuery.toLowerCase();
    return clients.filter((client) => {
      return (
        client.name.toLowerCase().includes(query) ||
        (client.contact_name || "").toLowerCase().includes(query) ||
        (client.email || "").toLowerCase().includes(query) ||
        (client.phone || "").toLowerCase().includes(query)
      );
    });
  }, [clients, searchQuery]);

  const clientsWithProjects = clients.filter((client) => (projectCountByClient[client.id] || 0) > 0).length;

  const openCreateDialog = () => {
    setEditingClient(null);
    setFormValues(emptyClientForm);
    setFormOpen(true);
  };

  const openEditDialog = (client: Client) => {
    setEditingClient(client);
    setFormValues({
      name: client.name,
      contact_name: client.contact_name || "",
      email: client.email || "",
      phone: client.phone || "",
      address: client.address || "",
      notes: client.notes || "",
    });
    setFormOpen(true);
  };

  const handleSaveClient = async () => {
    const name = formValues.name.trim();
    if (!name) return;

    const payload = {
      name,
      contact_name: formValues.contact_name.trim() || null,
      email: formValues.email.trim() || null,
      phone: formValues.phone.trim() || null,
      address: formValues.address.trim() || null,
      notes: formValues.notes.trim() || null,
    };

    if (editingClient) {
      await updateClient.mutateAsync({ id: editingClient.id, ...payload });
    } else {
      await createClient.mutateAsync(payload);
    }

    setFormOpen(false);
    setEditingClient(null);
    setFormValues(emptyClientForm);
  };

  const handleDeleteClient = async () => {
    if (!deletingClient) return;
    await deleteClient.mutateAsync(deletingClient.id);
    setDeleteDialogOpen(false);
    setDeletingClient(null);
  };

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Error</AlertTitle>
        <AlertDescription>Failed to load clients. Please try again.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Clients</h1>
          <p className="text-muted-foreground">Manage customer profiles and contact details.</p>
        </div>
        <Button onClick={openCreateDialog} className="gap-2">
          <Plus className="h-4 w-4" />
          Add Client
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Total Clients</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{clients.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Clients with Projects</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{clientsWithProjects}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Search Results</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{filteredClients.length}</p>
          </CardContent>
        </Card>
      </div>

      <div className="relative max-w-md">
        <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
        <Input
          placeholder="Search by name, email, phone..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          className="pl-9"
        />
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : filteredClients.length === 0 ? (
        <div className="border border-dashed rounded-lg min-h-[240px] flex flex-col items-center justify-center text-center px-6">
          <Users className="h-10 w-10 text-muted-foreground/60 mb-3" />
          <h2 className="text-lg font-semibold">No clients found</h2>
          <p className="text-muted-foreground mb-4">
            {clients.length === 0
              ? "Create your first client to start new projects."
              : "No clients match your current search."}
          </p>
          {clients.length === 0 && (
            <Button onClick={openCreateDialog}>
              <Plus className="h-4 w-4 mr-2" />
              Add First Client
            </Button>
          )}
        </div>
      ) : (
        <div className="border rounded-lg">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Projects</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredClients.map((client) => {
                const projectCount = projectCountByClient[client.id] || 0;
                return (
                  <TableRow key={client.id}>
                    <TableCell className="font-medium">{client.name}</TableCell>
                    <TableCell>{client.contact_name || "-"}</TableCell>
                    <TableCell>{client.email || "-"}</TableCell>
                    <TableCell>{client.phone || "-"}</TableCell>
                    <TableCell>
                      <Badge variant={projectCount > 0 ? "default" : "secondary"}>
                        {projectCount}
                      </Badge>
                    </TableCell>
                    <TableCell>{new Date(client.updated_at).toLocaleDateString()}</TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => openEditDialog(client)}
                          aria-label={`Edit ${client.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          onClick={() => {
                            setDeletingClient(client);
                            setDeleteDialogOpen(true);
                          }}
                          aria-label={`Delete ${client.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{editingClient ? "Edit Client" : "Add Client"}</DialogTitle>
            <DialogDescription>
              Capture contact details so projects can be linked correctly.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="client-name">Client Name *</Label>
                <Input
                  id="client-name"
                  value={formValues.name}
                  onChange={(event) =>
                    setFormValues((prev) => ({ ...prev, name: event.target.value }))
                  }
                  placeholder="Client or business name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="client-contact">Contact Person</Label>
                <Input
                  id="client-contact"
                  value={formValues.contact_name}
                  onChange={(event) =>
                    setFormValues((prev) => ({ ...prev, contact_name: event.target.value }))
                  }
                  placeholder="Primary contact"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="client-email">Email</Label>
                <Input
                  id="client-email"
                  type="email"
                  value={formValues.email}
                  onChange={(event) =>
                    setFormValues((prev) => ({ ...prev, email: event.target.value }))
                  }
                  placeholder="name@example.com"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="client-phone">Phone</Label>
                <Input
                  id="client-phone"
                  value={formValues.phone}
                  onChange={(event) =>
                    setFormValues((prev) => ({ ...prev, phone: event.target.value }))
                  }
                  placeholder="+1 ..."
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="client-address">Address</Label>
              <Textarea
                id="client-address"
                value={formValues.address}
                onChange={(event) =>
                  setFormValues((prev) => ({ ...prev, address: event.target.value }))
                }
                rows={2}
                placeholder="Street, city, state..."
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="client-notes">Notes</Label>
              <Textarea
                id="client-notes"
                value={formValues.notes}
                onChange={(event) =>
                  setFormValues((prev) => ({ ...prev, notes: event.target.value }))
                }
                rows={3}
                placeholder="Important preferences or context..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => void handleSaveClient()}
              disabled={
                !formValues.name.trim() ||
                createClient.isPending ||
                updateClient.isPending
              }
            >
              {createClient.isPending || updateClient.isPending ? "Saving..." : "Save Client"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Client</AlertDialogTitle>
            <AlertDialogDescription>
              Delete &quot;{deletingClient?.name}&quot;? This cannot be undone. If the client has linked
              projects, delete or reassign those first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDeleteClient()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteClient.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
