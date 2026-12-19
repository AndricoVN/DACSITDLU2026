CREATE DATABASE [lms_datawarehouse_v2];
GO

USE lms_datawarehouse_v2
GO

CREATE TABLE Dim_Date (
    DateKey INT PRIMARY KEY,
    FullDate DATE NOT NULL,
    DayOfWeek TINYINT NOT NULL,
    DayName NVARCHAR(20) NOT NULL,
    DayOfMonth TINYINT NOT NULL,
    DayOfYear SMALLINT NOT NULL,
    WeekOfYear TINYINT NOT NULL,
    MonthName NVARCHAR(20) NOT NULL,
    MonthOfYear TINYINT NOT NULL,
    Quarter TINYINT NOT NULL,
    Year INT NOT NULL,
    IsWeekend BIT NOT NULL DEFAULT 0
);
CREATE INDEX IX_Dim_Date_FullDate ON Dim_Date(FullDate);
GO

CREATE TABLE Dim_User (
    UserKey INT IDENTITY(1,1) PRIMARY KEY,
    SourceUserID BIGINT NOT NULL UNIQUE,
    Username NVARCHAR(100) NOT NULL,
    PasswordHash NVARCHAR(255) NOT NULL DEFAULT '',
    IdNumber NVARCHAR(100) NULL,
    FullName NVARCHAR(200) NOT NULL,
    Email NVARCHAR(100) NULL,
    Department NVARCHAR(255) NULL,
    Institution NVARCHAR(255) NULL,
    IsSuspended BIT NOT NULL DEFAULT 0,
    IsStudent BIT NOT NULL DEFAULT 0,
    CreatedAt DATETIME NULL
);
CREATE INDEX IX_Dim_User_Username ON Dim_User(Username);
GO

CREATE TABLE Dim_Course (
    CourseKey INT IDENTITY(1,1) PRIMARY KEY,
    SourceCourseID BIGINT NOT NULL UNIQUE,
    CourseName NVARCHAR(1000) NOT NULL,
    CourseShortName NVARCHAR(255) NOT NULL,
    CourseCode NVARCHAR(100) NULL,
    StartDate DATETIME NULL,
    EndDate DATETIME NULL
);
GO

CREATE TABLE Fact_Enrollment (
    EnrollmentKey INT IDENTITY(1,1) PRIMARY KEY,
    SourceEnrollmentID BIGINT NULL,
    UserKey INT NOT NULL,
    CourseKey INT NOT NULL,
    EnrollmentStatus NVARCHAR(20) NOT NULL DEFAULT 'active',
    TimeStart DATETIME NULL,
    TimeEnd DATETIME NULL,
    IsActive BIT NOT NULL DEFAULT 1,
    LastUpdated DATETIME2(7) NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT UQ_FE_User_Course UNIQUE (UserKey, CourseKey),
    CONSTRAINT FK_FE_User FOREIGN KEY (UserKey) REFERENCES Dim_User(UserKey),
    CONSTRAINT FK_FE_Course FOREIGN KEY (CourseKey) REFERENCES Dim_Course(CourseKey)
);
CREATE INDEX IX_FE_User ON Fact_Enrollment(UserKey);
CREATE INDEX IX_FE_Course ON Fact_Enrollment(CourseKey);
GO

CREATE TABLE Dim_Assign (
    AssignKey INT IDENTITY(1,1) PRIMARY KEY,
    SourceAssignID BIGINT NOT NULL UNIQUE,
    CourseKey INT NOT NULL,
    AssignName NVARCHAR(1000) NOT NULL,
    AllowFromDate DATETIME NULL,
    DueDate DATETIME NULL,
    MaxGrade DECIMAL(10,2) NULL,
    IsGroupAssign BIT NOT NULL DEFAULT 0,
    IsVisible BIT NULL,
    CONSTRAINT FK_DimAssign_Course FOREIGN KEY (CourseKey) REFERENCES Dim_Course(CourseKey)
);
GO

IF OBJECT_ID('dbo.Dim_Quiz', 'U') IS NULL
BEGIN
CREATE TABLE Dim_Quiz (
    QuizKey INT IDENTITY(1,1) PRIMARY KEY,
    SourceQuizID BIGINT NOT NULL UNIQUE,
    CourseKey INT NOT NULL,
    QuizName NVARCHAR(1000) NOT NULL,
    TimeOpen DATETIME NULL,
    TimeClose DATETIME NULL,
    TimeLimitMinutes INT NOT NULL DEFAULT 0,
    MaxGrade DECIMAL(10,2) NULL,
    HasGradeItem BIT NOT NULL DEFAULT 0,
    CONSTRAINT FK_DimQuiz_Course FOREIGN KEY (CourseKey) REFERENCES Dim_Course(CourseKey)
);
END
GO

CREATE TABLE Fact_Course_Grades (
    CourseGradeKey BIGINT IDENTITY(1,1) PRIMARY KEY,
    UserKey INT NOT NULL,
    CourseKey INT NOT NULL,
    DateKey INT NULL,
    RawGrade DECIMAL(10,2) NULL,
    MaxGrade DECIMAL(10,2) NULL,
    GradeScaled10 DECIMAL(10,2) NULL,
    LetterGrade VARCHAR(5) NULL,
    GradeClassification NVARCHAR(50) NULL,
    IsPassed BIT NOT NULL DEFAULT 0,
    LastUpdated DATETIME2(7) NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT UQ_FCG_User_Course UNIQUE (UserKey, CourseKey),
    CONSTRAINT FK_FCG_User FOREIGN KEY (UserKey) REFERENCES Dim_User(UserKey),
    CONSTRAINT FK_FCG_Course FOREIGN KEY (CourseKey) REFERENCES Dim_Course(CourseKey),
    CONSTRAINT FK_FCG_Date FOREIGN KEY (DateKey) REFERENCES Dim_Date(DateKey)
);
CREATE INDEX IX_FCG_User ON Fact_Course_Grades(UserKey);
GO

IF OBJECT_ID('dbo.Fact_Quiz_Grades', 'U') IS NULL
BEGIN
CREATE TABLE Fact_Quiz_Grades (
    QuizGradeKey BIGINT IDENTITY(1,1) PRIMARY KEY,
    UserKey INT NOT NULL,
    QuizKey INT NOT NULL,
    CourseKey INT NOT NULL,
    DateKey INT NULL,
    SourceGradeItemID BIGINT NOT NULL,
    RawGrade DECIMAL(10,2) NULL,
    MaxGrade DECIMAL(10,2) NULL,
    GradeScaled10 DECIMAL(10,2) NULL,
    LetterGrade VARCHAR(5) NULL,
    GradeClassification NVARCHAR(50) NULL,
    IsPassed BIT NOT NULL DEFAULT 0,
    LastUpdated DATETIME2(7) NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT UQ_FQG_User_Quiz UNIQUE (UserKey, QuizKey),
    CONSTRAINT FK_FQG_User FOREIGN KEY (UserKey) REFERENCES Dim_User(UserKey),
    CONSTRAINT FK_FQG_Quiz FOREIGN KEY (QuizKey) REFERENCES Dim_Quiz(QuizKey),
    CONSTRAINT FK_FQG_Course FOREIGN KEY (CourseKey) REFERENCES Dim_Course(CourseKey),
    CONSTRAINT FK_FQG_Date FOREIGN KEY (DateKey) REFERENCES Dim_Date(DateKey)
);
CREATE INDEX IX_FQG_User ON Fact_Quiz_Grades(UserKey);
END
GO

CREATE TABLE Fact_Assign_Submissions (
    SubmissionKey BIGINT IDENTITY(1,1) PRIMARY KEY,
    SourceSubmissionID BIGINT NULL,
    UserKey INT NOT NULL,
    AssignKey INT NOT NULL,
    CourseKey INT NOT NULL,
    DateKey INT NULL,
    SubmissionStatus NVARCHAR(20) NOT NULL,
    IsLate BIT NOT NULL DEFAULT 0,
    DaysLate INT NOT NULL DEFAULT 0,
    Grade DECIMAL(10,2) NULL,
    GradeScaled10 DECIMAL(10,2) NULL,
    IsPassed BIT NOT NULL DEFAULT 0,
    SubmissionTime DATETIME NULL,
    DueDate DATETIME NULL,
    AttemptNumber INT NULL,
    LastUpdated DATETIME2(7) NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT UQ_FAS_User_Assign UNIQUE (UserKey, AssignKey),
    CONSTRAINT FK_FAS_User FOREIGN KEY (UserKey) REFERENCES Dim_User(UserKey),
    CONSTRAINT FK_FAS_Assign FOREIGN KEY (AssignKey) REFERENCES Dim_Assign(AssignKey),
    CONSTRAINT FK_FAS_Course FOREIGN KEY (CourseKey) REFERENCES Dim_Course(CourseKey),
    CONSTRAINT FK_FAS_Date FOREIGN KEY (DateKey) REFERENCES Dim_Date(DateKey)
);
CREATE INDEX IX_FAS_User ON Fact_Assign_Submissions(UserKey);
GO

IF OBJECT_ID('dbo.Fact_Course_Announcement', 'U') IS NULL
BEGIN
CREATE TABLE Fact_Course_Announcement (
    AnnouncementKey BIGINT IDENTITY(1,1) PRIMARY KEY,
    SourceDiscussionID BIGINT NOT NULL UNIQUE,
    SourceForumID BIGINT NULL,
    CourseKey INT NULL,
    AuthorUserKey INT NULL,
    DateKey INT NULL,
    ForumType NVARCHAR(20) NOT NULL,
    Title NVARCHAR(1000) NOT NULL,
    Content NVARCHAR(MAX) NULL,
    Pinned BIT NOT NULL DEFAULT 0,
    ReplyCount INT NOT NULL DEFAULT 0,
    CreatedAt DATETIME NULL,
    ModifiedAt DATETIME NULL,
    LastUpdated DATETIME2(7) NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_FCA_Course FOREIGN KEY (CourseKey) REFERENCES Dim_Course(CourseKey),
    CONSTRAINT FK_FCA_Author FOREIGN KEY (AuthorUserKey) REFERENCES Dim_User(UserKey),
    CONSTRAINT FK_FCA_Date FOREIGN KEY (DateKey) REFERENCES Dim_Date(DateKey)
);
CREATE INDEX IX_FCA_Course ON Fact_Course_Announcement(CourseKey);
END
GO
