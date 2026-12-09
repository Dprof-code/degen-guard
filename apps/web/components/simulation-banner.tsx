/** Shown on anything with `isSimulated`, and cannot be dismissed. */
export function SimulationBanner() {
  return (
    <div role="status" className="bg-[#ffd873] px-4 py-2 text-center font-semibold text-[#3d2c00]">
      SIMULATION — recorded data with scripted changes
    </div>
  );
}
