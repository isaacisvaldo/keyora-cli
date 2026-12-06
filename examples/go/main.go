package main

import (
	"fmt"
	"os"
)

func main() {
	_, configured := os.LookupEnv("DEMO_VALUE")
	fmt.Println("Configured:", configured)
}
