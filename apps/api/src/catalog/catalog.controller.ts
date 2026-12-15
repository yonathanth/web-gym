import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import {
  categorySchema,
  productListQuerySchema,
  productSchema,
  productUpdateSchema,
  supplierSchema,
  type CategorySummary,
  type ProductSummary,
  type SupplierSummary,
} from "@gym/shared";
import { z } from "zod";
import { RequireAnyPermission, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { CategoriesService } from "./categories.service.js";
import { ProductsService } from "./products.service.js";
import { SuppliersService } from "./suppliers.service.js";

const listFlags = z.object({ archived: z.enum(["true", "false"]).default("false").transform((v) => v === "true"), search: z.string().trim().max(100).optional() });

@Controller("catalog")
export class CatalogController {
  constructor(
    private readonly categories: CategoriesService,
    private readonly products: ProductsService,
    private readonly suppliers: SuppliersService,
  ) {}

  @RequireAnyPermission("catalog.view", "inventory.view")
  @Get("categories")
  listCategories(@Query(new ZodPipe(listFlags)) q: z.output<typeof listFlags>): Promise<CategorySummary[]> {
    return this.categories.list(q.archived);
  }

  @RequirePermission("catalog.manage")
  @Post("categories")
  async createCategory(@Body(new ZodPipe(categorySchema)) body: z.output<typeof categorySchema>) {
    return this.categories.create(body);
  }

  @RequirePermission("catalog.manage")
  @Patch("categories/:id")
  updateCategory(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(categorySchema)) body: z.output<typeof categorySchema>) {
    return this.categories.update(id, body);
  }

  @RequirePermission("catalog.manage")
  @Post("categories/:id/archive")
  @HttpCode(HttpStatus.OK)
  archiveCategory(@Param("id", ParseUUIDPipe) id: string) {
    return this.categories.setArchived(id, true);
  }

  @RequirePermission("catalog.manage")
  @Post("categories/:id/restore")
  @HttpCode(HttpStatus.OK)
  restoreCategory(@Param("id", ParseUUIDPipe) id: string) {
    return this.categories.setArchived(id, false);
  }

  @RequireAnyPermission("catalog.view", "inventory.view")
  @Get("products")
  listProducts(@Query(new ZodPipe(productListQuerySchema)) q: z.output<typeof productListQuerySchema>): Promise<ProductSummary[]> {
    return this.products.list(q);
  }

  @RequireAnyPermission("catalog.view", "inventory.view")
  @Get("products/:id")
  getProduct(@Param("id", ParseUUIDPipe) id: string): Promise<ProductSummary> {
    return this.products.get(id);
  }

  @RequirePermission("catalog.manage")
  @Post("products")
  createProduct(@Body(new ZodPipe(productSchema)) body: z.output<typeof productSchema>): Promise<ProductSummary> {
    return this.products.create(body);
  }

  @RequirePermission("catalog.manage")
  @Patch("products/:id")
  updateProduct(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(productUpdateSchema)) body: z.output<typeof productUpdateSchema>): Promise<ProductSummary> {
    return this.products.update(id, body);
  }

  @RequirePermission("catalog.manage")
  @Post("products/:id/archive")
  @HttpCode(HttpStatus.OK)
  archiveProduct(@Param("id", ParseUUIDPipe) id: string): Promise<ProductSummary> {
    return this.products.setArchived(id, true);
  }

  @RequirePermission("catalog.manage")
  @Post("products/:id/restore")
  @HttpCode(HttpStatus.OK)
  restoreProduct(@Param("id", ParseUUIDPipe) id: string): Promise<ProductSummary> {
    return this.products.setArchived(id, false);
  }

  @RequireAnyPermission("inventory.view", "inventory.receive", "catalog.view")
  @Get("suppliers")
  listSuppliers(@Query(new ZodPipe(listFlags)) q: z.output<typeof listFlags>): Promise<SupplierSummary[]> {
    return this.suppliers.list(q.archived, q.search);
  }

  @RequireAnyPermission("catalog.manage", "inventory.receive")
  @Post("suppliers")
  createSupplier(@Body(new ZodPipe(supplierSchema)) body: z.output<typeof supplierSchema>): Promise<SupplierSummary> {
    return this.suppliers.create(body);
  }

  @RequireAnyPermission("catalog.manage", "inventory.receive")
  @Patch("suppliers/:id")
  updateSupplier(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(supplierSchema)) body: z.output<typeof supplierSchema>): Promise<SupplierSummary> {
    return this.suppliers.update(id, body);
  }

  @RequirePermission("catalog.manage")
  @Post("suppliers/:id/archive")
  @HttpCode(HttpStatus.OK)
  archiveSupplier(@Param("id", ParseUUIDPipe) id: string): Promise<SupplierSummary> {
    return this.suppliers.setArchived(id, true);
  }

  @RequirePermission("catalog.manage")
  @Post("suppliers/:id/restore")
  @HttpCode(HttpStatus.OK)
  restoreSupplier(@Param("id", ParseUUIDPipe) id: string): Promise<SupplierSummary> {
    return this.suppliers.setArchived(id, false);
  }
}
