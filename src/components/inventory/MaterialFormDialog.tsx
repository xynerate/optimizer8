import React, { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2 } from "lucide-react";
import type {
  MaterialDefinition,
  GrainDirection,
  LayoutMode,
  UnitType,
} from "@/lib/material-inventory-types";
import {
  GRAIN_DIRECTIONS,
  LAYOUT_MODES,
  UNIT_TYPES,
  calcEffectiveCost,
  calcArea,
  calcVolume,
  shouldReorder,
} from "@/lib/material-inventory-types";
import type { Tables } from "@/types/supabase";

type MaterialDefinitionRow = Tables<"material_definitions">;

const materialSchema = z.object({
  material_name: z.string().min(1, "Material name is required"),
  has_grain: z.boolean(),
  grain_direction: z.enum(GRAIN_DIRECTIONS as unknown as [string, ...string[]]),
  force_part_rotation: z.boolean(),
  preferred_layout_mode: z.enum(LAYOUT_MODES as unknown as [string, ...string[]]),
  thickness_mm: z.coerce.number().min(0.1, "Thickness must be positive"),
  width_mm: z.coerce.number().min(1, "Width must be positive"),
  length_mm: z.coerce.number().min(1, "Length must be positive"),
  part_padding_mm: z.coerce.number().min(0, "Padding cannot be negative"),
  unit_cost: z.coerce.number().min(0, "Unit cost cannot be negative"),
  unit_type: z.enum(UNIT_TYPES as unknown as [string, ...string[]]),
  inventory_count: z.coerce.number().min(0, "Inventory cannot be negative"),
  can_buy_more: z.boolean(),
  vendor_name: z.string(),
  markup_percentage: z.coerce.number().min(0, "Markup cannot be negative"),
  tax_rate_1: z.coerce.number().min(0, "Tax rate cannot be negative"),
  tax_rate_2: z.coerce.number().min(0, "Tax rate cannot be negative"),
  trim_left_right_mm: z.coerce.number().min(0, "Trim cannot be negative"),
  trim_top_bottom_mm: z.coerce.number().min(0, "Trim cannot be negative"),
  reorder_threshold: z.coerce.number().min(0, "Threshold cannot be negative"),
});

type FormData = z.infer<typeof materialSchema>;

interface MaterialFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  brandId: string;
  material?: MaterialDefinitionRow | null;
  onSubmit: (data: FormData) => Promise<void>;
  isSubmitting: boolean;
}

const defaultValues: FormData = {
  material_name: "",
  has_grain: false,
  grain_direction: "Doesn't matter",
  force_part_rotation: false,
  preferred_layout_mode: "Standard",
  thickness_mm: 20,
  width_mm: 3000,
  length_mm: 1400,
  part_padding_mm: 0,
  unit_cost: 0,
  unit_type: "slab",
  inventory_count: 0,
  can_buy_more: true,
  vendor_name: "",
  markup_percentage: 0,
  tax_rate_1: 0,
  tax_rate_2: 0,
  trim_left_right_mm: 0,
  trim_top_bottom_mm: 0,
  reorder_threshold: 1,
};

export function MaterialFormDialog({
  open,
  onOpenChange,
  brandId,
  material,
  onSubmit,
  isSubmitting,
}: MaterialFormDialogProps) {
  const form = useForm<FormData>({
    resolver: zodResolver(materialSchema),
    defaultValues,
  });

  useEffect(() => {
    if (open) {
      if (material) {
        form.reset({
          material_name: material.material_name,
          has_grain: material.has_grain,
          grain_direction: material.grain_direction as GrainDirection,
          force_part_rotation: material.force_part_rotation,
          preferred_layout_mode: material.preferred_layout_mode as LayoutMode,
          thickness_mm: material.thickness_mm,
          width_mm: material.width_mm,
          length_mm: material.length_mm,
          part_padding_mm: material.part_padding_mm,
          unit_cost: material.unit_cost,
          unit_type: material.unit_type as UnitType,
          inventory_count: material.inventory_count,
          can_buy_more: material.can_buy_more ?? true,
          vendor_name: material.vendor_name ?? "",
          markup_percentage: material.markup_percentage,
          tax_rate_1: material.tax_rate_1,
          tax_rate_2: material.tax_rate_2,
          trim_left_right_mm: material.trim_left_right_mm,
          trim_top_bottom_mm: material.trim_top_bottom_mm,
          reorder_threshold: material.reorder_threshold,
        });
      } else {
        form.reset(defaultValues);
      }
    }
  }, [open, material, form]);

  const handleSubmit = async (data: FormData) => {
    await onSubmit(data);
    onOpenChange(false);
  };

  const values = form.watch();
  const computedMaterial: MaterialDefinition = {
    ...values,
    id: material?.id ?? "",
    brand_id: brandId,
  } as MaterialDefinition;
  const effectiveCost = calcEffectiveCost(computedMaterial);
  const area = calcArea(computedMaterial);
  const volume = calcVolume(computedMaterial);
  const needsReorder = shouldReorder(computedMaterial);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{material ? "Edit Material" : "Add Material"}</DialogTitle>
          <DialogDescription>
            {material
              ? "Update the material definition."
              : "Add a new material under this brand."}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
            <Tabs defaultValue="info" className="w-full">
              <TabsList className="grid w-full grid-cols-5">
                <TabsTrigger value="info">Info</TabsTrigger>
                <TabsTrigger value="dimensions">Slab size</TabsTrigger>
                <TabsTrigger value="inventory">Inventory</TabsTrigger>
                <TabsTrigger value="trim">Trim</TabsTrigger>
                <TabsTrigger value="calculations">Calculations</TabsTrigger>
              </TabsList>

              <TabsContent value="info" className="space-y-4 pt-4">
                <FormField
                  control={form.control}
                  name="material_name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Material Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. Calacatta White" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="flex flex-wrap gap-6">
                  <FormField
                    control={form.control}
                    name="has_grain"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2">
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0">Has Grain</FormLabel>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="force_part_rotation"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2">
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0">Force Part Rotation</FormLabel>
                      </FormItem>
                    )}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="grain_direction"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Grain Direction</FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {GRAIN_DIRECTIONS.map((d) => (
                              <SelectItem key={d} value={d}>
                                {d}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="preferred_layout_mode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Preferred Layout Mode</FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {LAYOUT_MODES.map((m) => (
                              <SelectItem key={m} value={m}>
                                {m}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </TabsContent>

              <TabsContent value="dimensions" className="space-y-4 pt-4">
                <p className="text-sm text-muted-foreground">
                  Each material defines one slab size. Add multiple materials under the same brand for different sizes (e.g. 20mm and 30mm, or different lengths).
                </p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <FormField
                    control={form.control}
                    name="thickness_mm"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Thickness (mm) *</FormLabel>
                        <FormControl>
                          <Input type="number" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="width_mm"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Width (mm) *</FormLabel>
                        <FormControl>
                          <Input type="number" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="length_mm"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Length (mm) *</FormLabel>
                        <FormControl>
                          <Input type="number" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="part_padding_mm"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Part Padding (mm)</FormLabel>
                        <FormControl>
                          <Input type="number" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </TabsContent>

              <TabsContent value="inventory" className="space-y-4 pt-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="unit_cost"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Unit Cost ($)</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            step="0.01"
                            {...field}
                            value={field.value ?? ""}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="unit_type"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Unit Type</FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {UNIT_TYPES.map((u) => (
                              <SelectItem key={u} value={u}>
                                {u}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="inventory_count"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Inventory Count</FormLabel>
                        <FormControl>
                          <Input type="number" min={0} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="can_buy_more"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2 pt-8">
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0">Can Buy More</FormLabel>
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name="vendor_name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Vendor Name</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. Stone Supplier Inc" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="grid grid-cols-3 gap-4">
                  <FormField
                    control={form.control}
                    name="markup_percentage"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Markup (%)</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            step="0.01"
                            {...field}
                            value={field.value ?? ""}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="tax_rate_1"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Tax Rate 1 (%)</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            step="0.01"
                            {...field}
                            value={field.value ?? ""}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="tax_rate_2"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Tax Rate 2 (%)</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            step="0.01"
                            {...field}
                            value={field.value ?? ""}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name="reorder_threshold"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Reorder Threshold</FormLabel>
                      <FormControl>
                        <Input type="number" min={0} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </TabsContent>

              <TabsContent value="trim" className="space-y-4 pt-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="trim_left_right_mm"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Left/Right Trim (mm)</FormLabel>
                        <FormControl>
                          <Input type="number" min={0} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="trim_top_bottom_mm"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Top/Bottom Trim (mm)</FormLabel>
                        <FormControl>
                          <Input type="number" min={0} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </TabsContent>

              <TabsContent value="calculations" className="space-y-4 pt-4">
                <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-2">
                  <p className="text-sm font-medium">Effective Cost</p>
                  <p className="text-2xl font-bold">
                    ${effectiveCost.toFixed(2)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    unitCost × (1 + markup/100) × (1 + tax1/100 + tax2/100)
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="rounded-lg border border-border bg-muted/30 p-4">
                    <p className="text-sm font-medium">Area</p>
                    <p className="text-xl font-bold">
                      {(area / 1_000_000).toFixed(4)} m²
                    </p>
                    <p className="text-xs text-muted-foreground">
                      width × length
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/30 p-4">
                    <p className="text-sm font-medium">Volume</p>
                    <p className="text-xl font-bold">
                      {(volume / 1_000_000_000).toFixed(6)} m³
                    </p>
                    <p className="text-xs text-muted-foreground">
                      width × length × thickness
                    </p>
                  </div>
                </div>
                {needsReorder && (
                  <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-4">
                    <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
                      Reorder Alert
                    </p>
                    <p className="text-muted-foreground">
                      Inventory ({values.inventory_count}) is below threshold (
                      {values.reorder_threshold}) and Can Buy More is enabled.
                    </p>
                  </div>
                )}
              </TabsContent>
            </Tabs>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                {material ? "Update Material" : "Add Material"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
