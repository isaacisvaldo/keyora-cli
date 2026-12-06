import os

print("Configured" if "DEMO_VALUE" in os.environ else "Missing configuration")
