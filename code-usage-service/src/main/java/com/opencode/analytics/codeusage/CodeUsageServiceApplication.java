package com.opencode.analytics.codeusage;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.mybatis.spring.annotation.MapperScan;

@SpringBootApplication
@MapperScan("com.opencode.analytics.codeusage.dao")
public class CodeUsageServiceApplication {
  public static void main(String[] args) {
    SpringApplication.run(CodeUsageServiceApplication.class, args);
  }
}
