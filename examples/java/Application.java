public class Application {
    public static void main(String[] args) {
        System.out.println(System.getenv("DEMO_VALUE") != null ? "Configured" : "Missing configuration");
    }
}
