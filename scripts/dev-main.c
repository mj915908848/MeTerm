// The macOS development executable stays identical across application changes.
// dyld loads the separately signed Rust library from this bundle.
extern void meterm_dev_run(void);

int main(void) {
    meterm_dev_run();
    return 0;
}
