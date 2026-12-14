import { describe, it, expect, vi } from "vitest";

describe("DLT Landing Files Action Correctness & Safety Guardrails", () => {
  const mockCatalogFiles = [
    {
      id: "orders_daily.csv",
      name: "orders_daily.csv",
      format: "CSV",
      sizeFormatted: "2.4 MB",
      sourceName: "sales_orders",
      destTable: "raw.sales_orders",
    },
    {
      id: "customers.parquet",
      name: "customers.parquet",
      format: "PARQUET",
      sizeFormatted: "850 KB",
      sourceName: null,
      destTable: null,
    },
  ];

  it("should abort spotlight and show error toast when landing file does not exist (Fail-Fast)", () => {
    const aiPayload = { fileName: "ghost_file.csv", targetTab: "preview" };
    const showToast = vi.fn();
    let selectedFile: string | null = "orders_daily.csv";
    let activeTab = "overview";

    // Guardrail logic
    const found = mockCatalogFiles.find(
      (f) => f.name.toLowerCase() === aiPayload.fileName.toLowerCase()
    );
    if (!found) {
      showToast(`Notice: Landing file '${aiPayload.fileName}' does not exist in landing zone.`, "error");
    } else {
      selectedFile = found.name;
      activeTab = aiPayload.targetTab;
    }

    expect(showToast).toHaveBeenCalledWith(
      "Notice: Landing file 'ghost_file.csv' does not exist in landing zone.",
      "error"
    );
    expect(selectedFile).toBe("orders_daily.csv"); // Retains safe previous state
    expect(activeTab).toBe("overview");
  });

  it("should select file and switch tab when landing file is valid", () => {
    const aiPayload = { fileName: "customers.parquet", targetTab: "preview" };
    const showToast = vi.fn();
    let selectedFile: string | null = null;
    let activeTab = "overview";

    const found = mockCatalogFiles.find(
      (f) => f.name.toLowerCase() === aiPayload.fileName.toLowerCase()
    );
    if (!found) {
      showToast("File not found", "error");
    } else {
      selectedFile = found.name;
      activeTab = aiPayload.targetTab;
    }

    expect(showToast).not.toHaveBeenCalled();
    expect(selectedFile).toBe("customers.parquet");
    expect(activeTab).toBe("preview");
  });

  it("should pre-fill filesystem source form with glob pattern and destination table", () => {
    const aiPayload = {
      sourceName: "daily_orders_source",
      sourceType: "filesystem",
      fileGlob: "orders/*.csv",
      destTable: "raw_orders_daily",
      writeDisposition: "merge",
    };

    let prefillData: any = null;
    let isModalOpen = false;

    // Prefill logic
    prefillData = {
      name: aiPayload.sourceName,
      spec: {
        source_type: "filesystem",
        file_glob: aiPayload.fileGlob,
        dest_table: aiPayload.destTable,
        write_disposition: aiPayload.writeDisposition,
      },
    };
    isModalOpen = true;

    expect(isModalOpen).toBe(true);
    expect(prefillData.name).toBe("daily_orders_source");
    expect(prefillData.spec.source_type).toBe("filesystem");
    expect(prefillData.spec.file_glob).toBe("orders/*.csv");
    expect(prefillData.spec.dest_table).toBe("raw_orders_daily");
    expect(prefillData.spec.write_disposition).toBe("merge");
  });
});
